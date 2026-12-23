export type AsyncStatus = 'initial' | 'pending' | 'success' | 'failure';

/** Resolves after `duration` milliseconds. */
export const wait = (duration = 0): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, duration));

/** Checks if `value` is a `Promise` (or thenable). */
export const is_promise = (value: unknown): value is Promise<unknown> =>
	value != null && typeof (value as Promise<unknown>).then === 'function';

/** Lets a generator run its `finally`, when its items won't all be taken. */
const close_iterator = (iterator: Iterator<unknown>): void => {
	try {
		iterator.return?.();
	} catch {
		// the error or abort that ended the run is the one to report
	}
};

/** The loop of `each_concurrent` and `map_concurrent`, which differ in what `on_value` does. */
const run_concurrent = async <T, R>(
	items: Iterable<T>,
	concurrency: number,
	fn: (item: T, index: number) => Promise<R> | R,
	signal: AbortSignal | undefined,
	on_value?: (value: R, index: number) => void
): Promise<void> => {
	if (!(concurrency >= 1)) {
		throw new Error('concurrency must be at least 1');
	}
	const iterator = items[Symbol.iterator]();
	signal?.throwIfAborted(); // after `items` gives its iterator, which can abort

	let next_index = 0;
	let active_count = 0;
	let ended = false;

	return new Promise((resolve, reject) => {
		const end = (): void => {
			ended = true;
			signal?.removeEventListener('abort', on_abort);
		};

		const fail = (error: unknown): void => {
			if (ended) return;
			end();
			close_iterator(iterator);
			reject(error); // eslint-disable-line @typescript-eslint/prefer-promise-reject-errors
		};

		function on_abort(): void {
			fail(signal!.reason);
		}

		signal?.addEventListener('abort', on_abort);

		const run_next = (): void => {
			while (active_count < concurrency) {
				if (ended) return; // `fn` can end the run before it returns, by aborting the signal
				let next;
				try {
					next = iterator.next();
				} catch (error) {
					if (ended) return;
					end();
					reject(error); // eslint-disable-line @typescript-eslint/prefer-promise-reject-errors
					return;
				}
				if (ended) {
					close_iterator(iterator); // `items` aborted the signal, and can't be closed while it runs
					return;
				}
				if (next.done) {
					if (active_count === 0) {
						end();
						resolve();
					}
					return;
				}
				const index = next_index++;
				const item = next.value;
				active_count++;

				new Promise<R>((r) => r(fn(item, index)))
					.then((value) => {
						if (ended) return;
						on_value?.(value, index);
						active_count--;
						run_next();
					})
					.catch(fail);
			}
		};

		run_next();
	});
};

/**
 * Runs `fn` on each item, at most `concurrency` at a time. It's `map_concurrent` without the
 * results, and handles errors and aborts the same way.
 *
 * @throws Error if `concurrency` isn't at least 1
 *
 * @example
 * ```ts
 * await each_concurrent(
 *   file_paths,
 *   5, // max 5 concurrent deletions
 *   async (path) => { await unlink(path); },
 * );
 * ```
 */
export const each_concurrent = <T>(
	items: Iterable<T>,
	concurrency: number,
	fn: (item: T, index: number) => Promise<void> | void,
	signal?: AbortSignal
): Promise<void> => run_concurrent(items, concurrency, fn, signal);

/**
 * Maps over items, at most `concurrency` at a time, with the results in input order.
 *
 * Fails fast: it rejects with the first error, or with the signal's reason on abort. Calls
 * already running aren't stopped. To stop them on abort, give `signal` to the work in `fn` too.
 *
 * @throws Error if `concurrency` isn't at least 1
 *
 * @example
 * ```ts
 * const results = await map_concurrent(
 *   file_paths,
 *   5, // max 5 concurrent reads
 *   async (path) => readFile(path, 'utf8'),
 * );
 * ```
 */
export const map_concurrent = async <T, R>(
	items: Iterable<T>,
	concurrency: number,
	fn: (item: T, index: number) => Promise<R> | R,
	signal?: AbortSignal
): Promise<Array<R>> => {
	const results: Array<R> = [];
	await run_concurrent(items, concurrency, fn, signal, (value, index) => {
		results[index] = value;
	});
	return results;
};

/**
 * Like `map_concurrent`, but collects each item's result or error instead of failing fast, as
 * `Promise.allSettled` does.
 *
 * On abort, resolves with partial results. Results already collected are kept, and every other
 * item that started is settled as rejected with the abort reason. That can include one whose
 * `fn` finished just before the abort. Items not yet started are left out, so the array can be
 * shorter than the input, and is empty when the signal was already aborted.
 *
 * An error thrown by `items` itself, as by a generator, rejects.
 *
 * @throws Error if `concurrency` isn't at least 1
 *
 * @example
 * ```ts
 * const results = await map_concurrent_settled(urls, 5, (url) => fetch(url));
 * for (const [i, result] of results.entries()) {
 *   if (result.status === 'fulfilled') {
 *     console.log(`${urls[i]}: ${result.value.status}`);
 *   } else {
 *     console.error(`${urls[i]}: ${result.reason}`);
 *   }
 * }
 * ```
 */
export const map_concurrent_settled = async <T, R>(
	items: Iterable<T>,
	concurrency: number,
	fn: (item: T, index: number) => Promise<R> | R,
	signal?: AbortSignal
): Promise<Array<PromiseSettledResult<R>>> => {
	if (!(concurrency >= 1)) {
		throw new Error('concurrency must be at least 1');
	}

	const results: Array<PromiseSettledResult<R>> = [];
	const iterator = items[Symbol.iterator]();
	let next_index = 0;
	let active_count = 0;
	let ended = false;

	return new Promise((resolve, reject) => {
		const cleanup = signal ? () => signal.removeEventListener('abort', on_abort) : undefined;

		const done = (): void => {
			cleanup?.();
			resolve(results);
		};

		function on_abort(): void {
			if (ended) return;
			ended = true;
			cleanup?.();
			close_iterator(iterator);
			const reason: unknown = signal!.reason;
			for (let i = 0; i < next_index; i++) {
				if (!(i in results)) {
					results[i] = { status: 'rejected', reason };
				}
			}
			resolve(results);
		}

		if (signal?.aborted) {
			resolve(results);
			return;
		}
		signal?.addEventListener('abort', on_abort);

		const run_next = (): void => {
			while (active_count < concurrency) {
				if (ended) return; // `fn` can end the run before it returns, by aborting the signal
				let next;
				try {
					next = iterator.next();
				} catch (error) {
					if (ended) return;
					ended = true;
					cleanup?.();
					reject(error); // eslint-disable-line @typescript-eslint/prefer-promise-reject-errors
					return;
				}
				if (ended) {
					close_iterator(iterator); // `items` aborted the signal, and can't be closed while it runs
					return;
				}
				if (next.done) {
					if (active_count === 0) done();
					return;
				}
				const index = next_index++;
				const item = next.value;
				active_count++;

				new Promise<R>((r) => r(fn(item, index)))
					.then((value) => {
						if (!ended) results[index] = { status: 'fulfilled', value };
					})
					.catch((reason: unknown) => {
						if (!ended) results[index] = { status: 'rejected', reason };
					})
					.finally(() => {
						if (ended) return;
						active_count--;
						run_next();
					});
			}
		};

		run_next();
	});
};

/**
 * An async semaphore, which lets at most `permits` holders run at a time, a fraction rounded up.
 * With `Infinity` permits, `acquire` never waits.
 */
export class AsyncSemaphore {
	#permits: number;
	#waiters: Array<() => void> = [];

	/** @throws Error if `permits` is negative or `NaN` */
	constructor(permits: number) {
		if (!(permits >= 0)) {
			throw new Error('permits must be >= 0');
		}
		this.#permits = permits;
	}

	/** Takes a permit, waiting in call order when none is free. */
	acquire(): Promise<void> {
		if (this.#permits > 0) {
			this.#permits--;
			return Promise.resolve();
		}
		return new Promise<void>((resolve) => {
			this.#waiters.push(resolve);
		});
	}

	/**
	 * Gives a permit back, handing it to the `acquire` that has waited longest.
	 *
	 * Call it once per `acquire`. An extra call adds a permit, which raises the limit for good.
	 */
	release(): void {
		const next = this.#waiters.shift();
		if (next) {
			next();
		} else {
			this.#permits++;
		}
	}
}
