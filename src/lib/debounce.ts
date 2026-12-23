export interface DebounceOptions {
	/** How long in milliseconds calls must stop for before `cb` runs. */
	delay: number;
}

/** A function wrapped by `debounce`. */
export interface Debounced<TArgs extends Array<any>> {
	(...args: TArgs): Promise<void>;
	/** Drops the waiting call, if there is one, and resolves its promise. A running `cb` runs on. */
	cancel: () => void;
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
		waiting = { deferred, timeout: setTimeout(run, delay) };
		return deferred.promise;
	};

	const cancel = (): void => {
		if (!waiting) return;
		clearTimeout(waiting.timeout);
		waiting.deferred.resolve();
		waiting = null;
	};

	return Object.assign(debounced, { cancel });
};
