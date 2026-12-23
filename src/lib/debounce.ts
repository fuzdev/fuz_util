export interface DebounceOptions {
	/** How long in milliseconds calls must stop for before `cb` runs. */
	delay: number;
}

/** A function wrapped by `debounce`. */
export interface Debounced<TArgs extends Array<any>> {
	(...args: TArgs): Promise<void>;
	/** Drops the waiting call, if there is one, and resolves its promise. A running `cb` runs on. */
	cancel: () => void;
	/**
	 * Runs the waiting call now, if there is one, such as to save as a page hides. `cb` starts before
	 * this returns. Returns that call's promise, or a resolved one when none waits, even if `cb` is
	 * running.
	 */
	flush: () => Promise<void>;
}

/**
 * Wraps `cb` so that it runs once calls have stopped for `delay`, with the arguments of the last,
 * such as to search when someone stops typing.
 *
 * Each call restarts the wait, so steady calls put `cb` off for as long as they go on. For a call
 * at least every so often, use `throttle`.
 *
 * The calls merged into one return the same promise, which settles as that call of `cb` does. Unlike
 * with `throttle`, calls of `cb` can overlap, when one takes longer than the pause before the next.
 */
export const debounce = <TArgs extends Array<any>>(
	cb: (...args: TArgs) => Promise<void> | void,
	{ delay }: DebounceOptions
): Debounced<TArgs> => {
	let waiting: {
		deferred: PromiseWithResolvers<void>;
		timeout: ReturnType<typeof setTimeout>;
		run: () => Promise<void>;
	} | null = null;

	const debounced = (...args: TArgs): Promise<void> => {
		if (waiting) clearTimeout(waiting.timeout);
		const deferred = waiting?.deferred ?? Promise.withResolvers<void>();
		const run = async (): Promise<void> => {
			waiting = null; // before calling, so a call that `cb` makes starts a new wait
			try {
				await cb(...args);
			} catch (error) {
				deferred.reject(error);
				return;
			}
			deferred.resolve();
		};
		const start_timer = (remaining: number): ReturnType<typeof setTimeout> => {
			// a longer timer overflows and fires at once, so a longer `delay` takes several
			const ms = Math.min(remaining, 2 ** 31 - 1);
			return setTimeout(() => {
				if (remaining > ms) waiting!.timeout = start_timer(remaining - ms);
				else void run();
			}, ms);
		};
		waiting = { deferred, timeout: start_timer(delay), run };
		return deferred.promise;
	};

	const cancel = (): void => {
		if (!waiting) return;
		clearTimeout(waiting.timeout);
		waiting.deferred.resolve();
		waiting = null;
	};

	const flush = (): Promise<void> => {
		if (!waiting) return Promise.resolve();
		const { deferred, timeout, run } = waiting;
		clearTimeout(timeout);
		void run();
		return deferred.promise;
	};

	return Object.assign(debounced, { cancel, flush });
};
