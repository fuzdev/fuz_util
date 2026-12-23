/**
 * Vitest assertions for patterns that recur across repos. This module imports `vitest`, an optional
 * peer dependency. For a logger to assert on, use `RecordingLogger`.
 *
 * @module
 */

import { assert } from 'vitest';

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
