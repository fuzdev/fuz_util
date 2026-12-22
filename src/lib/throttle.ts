import { create_deferred, wait, type Deferred } from './async.ts';
import { noop } from './function.ts';
import { EMPTY_OBJECT } from './object.ts';

export interface ThrottleOptions {
	/**
	 * The milliseconds a queued call waits, as `throttle` describes. It doesn't space out calls that
	 * run at once.
	 * @default 0
	 */
	delay?: number;
	/**
	 * Which calls run: `'leading'` only those made when none is running, `'trailing'` only queued
	 * ones, and `'both'` either. `'trailing'` isn't a debounce: a new call doesn't restart the wait, so
	 * steady calls still run `cb` once per wait.
	 * @default 'both'
	 */
	when?: 'both' | 'leading' | 'trailing';
}

/**
 * Wraps an async `cb` so that the calls made while one is running become a single later call, with
 * the arguments of the last.
 *
 * A call made when none is running or queued runs at once. So if `cb` settles before each next call,
 * nothing is throttled, whatever the `delay`. With a `when` of `'trailing'` such a call is queued
 * instead.
 *
 * Any other call is queued. A queued call runs `delay` after it was made, or, if another is still
 * running then, `delay` after that one settles. Calls made in the meantime replace its arguments,
 * don't restart the wait, and return the same promise. With a `when` of `'leading'` nothing is
 * queued: a call made while one is running is dropped, and returns the promise of the running one.
 *
 * A promise settles as its call of `cb` does. Later calls still run after a rejection.
 */
export const throttle = <T extends (...args: Array<any>) => Promise<void>>(
	cb: T,
	{ delay = 0, when = 'both' }: ThrottleOptions = EMPTY_OBJECT
): T => {
	let pending_promise: Promise<void> | null = null;
	let next_args: Array<any> | null = null;
	let next_deferred: Deferred<void> | null = null;

	const defer = (args: Array<any>): Promise<void> => {
		next_args = args;
		if (!next_deferred) {
			next_deferred = create_deferred<void>();
			setTimeout(flush, delay);
		}
		return next_deferred.promise;
	};

	const flush = async (): Promise<void> => {
		// calls never overlap, so a call still running delays this one until it settles plus `delay`
		if (pending_promise) {
			await pending_promise.then(noop, noop);
			await wait(delay);
		}
		// take the queued call and clear it before calling,
		// so a call made while this one runs opens a new window instead of being dropped
		const args = next_args!;
		const deferred = next_deferred!;
		next_args = null;
		next_deferred = null;
		try {
			await call(args);
		} catch (error) {
			deferred.reject(error);
			return;
		}
		deferred.resolve(); // resolve last to prevent synchronous call issues
	};

	const call = (args: Array<any>): Promise<void> => {
		const promise: Promise<void> = cb(...args).finally(() => {
			if (pending_promise === promise) pending_promise = null;
		});
		pending_promise = promise;
		return promise; // the one chain, so an unhandled rejection surfaces, unless a queued call is waiting on this one
	};

	return ((...args) => {
		if (pending_promise || next_deferred || when === 'trailing') {
			return when === 'leading' ? pending_promise : defer(args); // `'leading'` drops a call made during another
		} else {
			return call(args);
		}
	}) as T;
};
