import { EMPTY_OBJECT } from './object.ts';

export interface ThrottleOptions {
	/**
	 * The least time in milliseconds from when one call settles to when the next runs. With a `when` of
	 * `'trailing'`, the first call of a window waits as long too.
	 * @default 0
	 */
	delay?: number;
	/**
	 * Which calls run: `'leading'` only those made when `cb` is free to run, `'trailing'` only queued
	 * ones, and `'both'` either. `'trailing'` isn't a debounce: a new call doesn't restart the wait, so
	 * steady calls still run `cb` once per wait. To wait for calls to stop, use `debounce`.
	 * @default 'both'
	 */
	when?: 'both' | 'leading' | 'trailing';
}

/** A function wrapped by `throttle`. */
export type Throttled<T extends (...args: Array<any>) => Promise<void>> = T & {
	/**
	 * Runs the queued call without waiting out `delay`, such as to save as a page hides. `cb` starts
	 * before this returns, unless a call is running: then the queued one starts as that one settles, so
	 * they still don't overlap. Returns the promise of the queued call, else of the running one, else a
	 * resolved one.
	 */
	flush: () => Promise<void>;
};

/**
 * Wraps an async `cb` so that its calls never overlap, start at least `delay` after the last one
 * settled, and are merged when they come faster than that.
 *
 * A call made when `cb` is free to run, with none running and `delay` past, runs at once. Any other
 * call is queued until `cb` is free. Calls made in the meantime replace its arguments, don't restart
 * the wait, and return the same promise.
 *
 * With a `when` of `'trailing'` every call is queued, for at least `delay`. With `'leading'` none is:
 * a call made when `cb` isn't free is dropped, and returns the promise of the last one that ran.
 *
 * A promise settles as its call of `cb` does. Later calls still run after a rejection. A `cb` that
 * awaits a call it makes to the throttled function never settles, since that call waits for it.
 */
export const throttle = <T extends (...args: Array<any>) => Promise<void>>(
	cb: T,
	{ delay = 0, when = 'both' }: ThrottleOptions = EMPTY_OBJECT
): Throttled<T> => {
	let running = false;
	/** When `cb` is next free to run, by `performance.now()`. */
	let free_at = -Infinity;
	/** The last call that ran. */
	let last: Promise<void> | null = null;
	let queued: { args: Array<any>; deferred: PromiseWithResolvers<void> } | null = null;
	let timeout: ReturnType<typeof setTimeout> | undefined;
	/** Whether the queued call skips `delay` once the running one settles. */
	let flushing = false;

	const enqueue = (args: Array<any>): Promise<void> => {
		if (queued) {
			queued.args = args;
		} else {
			queued = { args, deferred: Promise.withResolvers() };
			if (when === 'trailing') free_at = performance.now() + delay;
			// a running call schedules the queued one when it settles
			if (!running) schedule_queued();
		}
		return queued.deferred.promise;
	};

	const schedule_queued = (): void => {
		timeout = setTimeout(
			() => {
				// timers can fire a little early
				if (performance.now() < free_at) schedule_queued();
				else void run_queued();
			},
			// a longer timer overflows and fires at once, so a longer `delay` takes several
			Math.min(Math.ceil(free_at - performance.now()), 2 ** 31 - 1)
		);
	};

	/** Runs the queued call. Calls are all queued while one is, so nothing is running. */
	const run_queued = async (): Promise<void> => {
		const { args, deferred } = queued!;
		// cleared before calling, so a call made while this one runs is queued after it
		queued = null;
		flushing = false;
		try {
			await call(args);
		} catch (error) {
			deferred.reject(error);
			return;
		}
		deferred.resolve();
	};

	const call = (args: Array<any>): Promise<void> => {
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		const finish = (): void => {
			running = false;
			free_at = performance.now() + delay;
			if (!queued) return;
			if (flushing) void run_queued();
			else schedule_queued();
		};
		// set before `cb` runs, so a call it makes before its first `await` doesn't overlap it
		running = true;
		last = promise;
		try {
			// `then` is inside the `try` too, so a `cb` that returns no promise can't leave it running
			cb(...args).then(
				() => {
					finish();
					resolve();
				},
				(error) => {
					finish();
					reject(error);
				}
			);
		} catch (error) {
			finish();
			resolve();
			throw error;
		}
		return promise; // only the caller handles it, so an unhandled rejection surfaces
	};

	const flush = (): Promise<void> => {
		if (!queued) return running ? last! : Promise.resolve();
		const { promise } = queued.deferred;
		if (running) {
			flushing = true;
		} else {
			clearTimeout(timeout);
			void run_queued();
		}
		return promise;
	};

	const throttled = ((...args) => {
		const free = !running && !queued && performance.now() >= free_at;
		if (free && when !== 'trailing') return call(args);
		return when === 'leading' ? last! : enqueue(args);
	}) as T;

	return Object.assign(throttled, { flush });
};
