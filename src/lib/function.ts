export const noop: (...args: Array<any>) => any = () => {};

/** Returns `resolved`, the same promise on every call. */
export const noop_async: (...args: Array<any>) => Promise<any> = () => resolved;

/** A shared `Promise` resolved with `undefined`. */
export const resolved = Promise.resolve();

export const identity = <T>(t: T): T => t;

/**
 * Represents a value wrapped in a function.
 * Useful for lazy values and bridging reactive boundaries in Svelte.
 */
export type Thunk<T> = () => T;

/**
 * Returns `value`, or the result of calling it if it's a function. So a function meant as the value
 * itself has to be wrapped in a `Thunk`.
 */
export const unthunk = <T>(value: T | Thunk<T>): T =>
	typeof value === 'function' ? (value as any)() : value;
