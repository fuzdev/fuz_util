/**
 * Random helpers over `Math.random`, or over a seeded PRNG passed as `random` for reproducible
 * results:
 *
 * - `create_random_xoshiro` for a numeric seed (recommended)
 * - `create_random_alea` for a string or several seeds
 *
 * `shuffle` differs: its `random` picks an integer from a range.
 *
 * @module
 */

import type { ArrayElement } from './types.ts';

/** A random number at or above `min` and below `max`, though rounding can return `max` itself. */
export const random_float = (min: number, max: number, random = Math.random): number =>
	random() * (max - min) + min;

/** A random integer from `min` to `max`, both included. The bounds must be integers. */
export const random_int = (min: number, max: number, random = Math.random): number =>
	Math.floor(random() * (max - min + 1)) + min;

export const random_boolean = (random = Math.random): boolean => random() > 0.5;

/** A random item of `arr`, or `undefined` when it's empty, which the type doesn't show. */
export const random_item = <T extends ReadonlyArray<any>>(
	arr: T,
	random = Math.random
): ArrayElement<T> => arr[random_int(0, arr.length - 1, random)];

/**
 * Shuffles `array` in place and returns it.
 *
 * With three or more items, some orders are likelier than others, because each item swaps with
 * any index and not only with those left to shuffle, as in a Fisher-Yates shuffle.
 *
 * @param random - picks an integer from its first argument to its second, both included, as
 * `random_int` does. A PRNG passed here typechecks and corrupts the array: pass
 * `(min, max) => random_int(min, max, prng)`.
 * @mutates array - reorders its items
 */
export const shuffle: <T extends Array<any>>(array: T, random?: typeof random_int) => T = (
	array,
	random = random_int
) => {
	const { length } = array;
	const max = length - 1;
	for (let i = 0; i < length; i++) {
		const index = random(0, max);
		if (i === index) continue;
		const item = array[index];
		array[index] = array[i];
		array[i] = item;
	}
	return array;
};
