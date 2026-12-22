/**
 * Vitest assertions and a mock `Logger`, for patterns that recur across repos. This module imports
 * `vitest`, which the consumer installs.
 *
 * @module
 */

import { assert, vi } from 'vitest';

import type { Logger } from './log.ts';

/**
 * Asserts that `obj[property]` is `value`, and narrows a discriminated union to the variants
 * that have it.
 *
 * @example
 * ```ts
 * type Shape =
 *   | {kind: 'circle'; radius: number}
 *   | {kind: 'square'; side: number};
 * const shape: Shape = get_shape();
 * assert_property(shape, 'kind', 'circle');
 * assert.strictEqual(shape.radius, 5); // `radius` now typed as `number`
 * ```
 */
// `const V` is load-bearing: without it TS widens V to the full key type
// (e.g. `'a' | 'b' | 'c'`) and `Extract<R, Record<P, V>>` reduces to `R`,
// silently skipping the narrowing.
export function assert_property<R extends object, P extends keyof R, const V extends R[P]>(
	obj: R,
	property: P,
	value: V
): asserts obj is Extract<R, Record<P, V>> {
	assert.strictEqual(obj[property], value);
}

/**
 * Asserts that `fn` rejects with an `Error`, whose message matches `pattern` when it's given,
 * and returns that error.
 */
export const assert_rejects = async (
	fn: () => Promise<unknown>,
	pattern?: RegExp
): Promise<Error> => {
	try {
		await fn();
	} catch (err) {
		assert(err instanceof Error, 'Expected rejection to be an Error');
		if (pattern) {
			assert.match(err.message, pattern);
		}
		return err;
	}
	// outside the `try`, so its `catch` doesn't take this failure for the rejection
	assert.fail('Expected to throw');
};

/**
 * A mock `Logger` whose `error`, `warn`, `info`, `debug`, and `raw` are `vi.fn()` mocks. The rest
 * of `Logger`, such as `child` and `level`, is `undefined` despite the type.
 *
 * Each array holds the first argument of each call to its method. The method's `mock.calls` has
 * every argument.
 */
export type MockLogger = Logger & {
	error_calls: Array<unknown>;
	warn_calls: Array<unknown>;
	info_calls: Array<unknown>;
	debug_calls: Array<unknown>;
};

export const create_mock_logger = (): MockLogger => {
	const error_calls: Array<unknown> = [];
	const warn_calls: Array<unknown> = [];
	const info_calls: Array<unknown> = [];
	const debug_calls: Array<unknown> = [];

	return {
		error: vi.fn((msg: unknown) => error_calls.push(msg)),
		warn: vi.fn((msg: unknown) => warn_calls.push(msg)),
		info: vi.fn((msg: unknown) => info_calls.push(msg)),
		debug: vi.fn((msg: unknown) => debug_calls.push(msg)),
		raw: vi.fn(),
		error_calls,
		warn_calls,
		info_calls,
		debug_calls
	} as unknown as MockLogger;
};
