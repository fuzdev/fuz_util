export type AsyncStatus = 'initial' | 'pending' | 'success' | 'failure';

/** Resolves after `duration` milliseconds. */
export const wait = (duration = 0): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, duration));

/** Checks if `value` is a `Promise` (or thenable). */
export const is_promise = (value: unknown): value is Promise<unknown> =>
	value != null && typeof (value as Promise<unknown>).then === 'function';

/** A promise with its `resolve` and `reject`, so other code can settle it. */
export interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason: any) => void;
}

export const create_deferred = <T>(): Deferred<T> => {
	let resolve!: (value: T) => void;
	let reject!: (reason: any) => void;
	const promise: Promise<T> = new Promise((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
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
export const each_concurrent = async <T>(
	items: Iterable<T>,
	concurrency: number,
	fn: (item: T, index: number) => Promise<void> | void,
	signal?: AbortSignal
): Promise<void> => {
	if (!(concurrency >= 1)) {
		throw new Error('concurrency must be at least 1');
	}

	const iterator = items[Symbol.iterator]();
	let next_index = 0;
	let active_count = 0;
	let rejected = false;

	return new Promise((resolve, reject) => {
		const cleanup = signal ? () => signal.removeEventListener('abort', on_abort) : undefined;

		const done = (): void => {
			cleanup?.();
			resolve();
		};

		const fail = (error: unknown): void => {
			if (rejected) return;
			rejected = true;
			cleanup?.();
			reject(error); // eslint-disable-line @typescript-eslint/prefer-promise-reject-errors
		};

		function on_abort(): void {
			fail(signal!.reason);
		}

		if (signal?.aborted) {
			fail(signal.reason);
			return;
		}
		signal?.addEventListener('abort', on_abort);

		const run_next = (): void => {
			if (rejected) return;

			// Spawn workers up to concurrency limit
			while (active_count < concurrency) {
				const next = iterator.next();
				if (next.done) {
					if (active_count === 0) done();
					return;
				}
				const index = next_index++;
				const item = next.value;
				active_count++;

				new Promise<void>((r) => r(fn(item, index)))
					.then(() => {
						if (rejected) return;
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
	if (!(concurrency >= 1)) {
		throw new Error('concurrency must be at least 1');
	}

	const results: Array<R> = [];
	const iterator = items[Symbol.iterator]();
	let next_index = 0;
	let active_count = 0;
	let rejected = false;

	return new Promise((resolve, reject) => {
		const cleanup = signal ? () => signal.removeEventListener('abort', on_abort) : undefined;

		const done = (): void => {
			cleanup?.();
			resolve(results);
		};

		const fail = (error: unknown): void => {
			if (rejected) return;
			rejected = true;
			cleanup?.();
			reject(error); // eslint-disable-line @typescript-eslint/prefer-promise-reject-errors
		};

		function on_abort(): void {
			fail(signal!.reason);
		}

		if (signal?.aborted) {
			fail(signal.reason);
			return;
		}
		signal?.addEventListener('abort', on_abort);

		const run_next = (): void => {
			if (rejected) return;

			// Spawn workers up to concurrency limit
			while (active_count < concurrency) {
				const next = iterator.next();
				if (next.done) {
					if (active_count === 0) done();
					return;
				}
				const index = next_index++;
				const item = next.value;
				active_count++;

				new Promise<R>((r) => r(fn(item, index)))
					.then((result) => {
						if (rejected) return;
						results[index] = result;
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
 * Like `map_concurrent`, but collects each item's result or error instead of failing fast, as
 * `Promise.allSettled` does.
 *
 * On abort, resolves with partial results: completed items keep their real settlements
 * and in-flight items are settled as rejected with the abort reason. Items not yet started
 * are left out, so the array can be shorter than the input, and is empty when the signal
 * was already aborted.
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
	let aborted = false;

	return new Promise((resolve) => {
		const cleanup = signal ? () => signal.removeEventListener('abort', on_abort) : undefined;

		const done = (): void => {
			cleanup?.();
			resolve(results);
		};

		function on_abort(): void {
			if (aborted) return;
			aborted = true;
			cleanup?.();
			// Settle in-flight items as rejected with the abort reason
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
			if (aborted) return;

			// Spawn workers up to concurrency limit
			while (active_count < concurrency) {
				const next = iterator.next();
				if (next.done) {
					if (active_count === 0) done();
					return;
				}
				const index = next_index++;
				const item = next.value;
				active_count++;

				new Promise<R>((r) => r(fn(item, index)))
					.then((value) => {
						if (!aborted) results[index] = { status: 'fulfilled', value };
					})
					.catch((reason: unknown) => {
						if (!aborted) results[index] = { status: 'rejected', reason };
					})
					.finally(() => {
						if (aborted) return;
						active_count--;
						run_next();
					});
			}
		};

		run_next();
	});
};

/**
 * An async semaphore, which lets at most `permits` holders run at a time. With `Infinity`
 * permits, `acquire` never waits.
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
