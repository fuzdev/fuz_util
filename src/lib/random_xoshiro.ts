/**
 * Xoshiro128**, a seedable pseudo-random number generator by David Blackman and Sebastiano Vigna.
 * It's the one to use for reproducible randomness, as in tests, simulations, and procedural
 * generation, unless the seed is a string (`random_alea.ts`).
 *
 * `npm run benchmark:random` compares its speed with `Math.random` and others, and
 * `npm run benchmark:random_quality` its distribution.
 *
 * @see https://prng.di.unimi.it/
 * @see https://vigna.di.unimi.it/ftp/papers/ScrambledLinear.pdf
 *
 * @module
 */

/*

Written in 2018 by David Blackman and Sebastiano Vigna (vigna@acm.org)

To the extent possible under law, the author has dedicated all copyright
and related and neighboring rights to this software to the public domain
worldwide. This software is distributed without any warranty.

See <https://creativecommons.org/publicdomain/zero/1.0/>.

*/

/** A generator, which returns a number in [0, 1) with 32 bits of precision when called. */
export interface RandomXoshiro {
	(): number;
	/** Returns an integer in [0, 2^32). */
	uint32: () => number;
	/** Returns a number in [0, 1) with 53 bits of precision, from two steps of the generator. */
	fract53: () => number;
	version: string;
	/** The seed as passed, or the time that stood in for it. */
	seed: number;
}

/**
 * Creates a generator whose sequence `seed` decides. Not for security: use
 * `crypto.getRandomValues` there.
 *
 * @param seed - truncated to a 32-bit integer, so `0.2` and `0.7` both give the sequence of `0`.
 * Defaults to `Date.now()`.
 */
export const create_random_xoshiro = (seed?: number): RandomXoshiro => {
	const actual_seed = seed ?? Date.now();
	let sm_state = actual_seed | 0;

	// expand single seed into 4 state words via SplitMix32
	let r = splitmix32_next(sm_state);
	let s0 = r.value;
	sm_state = r.state;
	r = splitmix32_next(sm_state);
	let s1 = r.value;
	sm_state = r.state;
	r = splitmix32_next(sm_state);
	let s2 = r.value;
	sm_state = r.state;
	r = splitmix32_next(sm_state);
	let s3 = r.value;

	// guard against all-zero state (absorbing fixed point)
	if ((s0 | s1 | s2 | s3) === 0) s0 = 1;

	const next_uint32 = (): number => {
		const result = Math.imul(rotl(Math.imul(s1, 5), 7), 9);
		const t = s1 << 9;

		s2 ^= s0;
		s3 ^= s1;
		s1 ^= s2;
		s0 ^= s3;
		s2 ^= t;
		s3 = rotl(s3, 11);

		return result >>> 0;
	};

	const random: RandomXoshiro = (): number => next_uint32() / 0x100000000; // 2^32

	random.uint32 = next_uint32;

	random.fract53 = (): number => {
		return random() + ((random() * 0x200000) | 0) * 1.1102230246251565e-16; // 2^-53
	};

	random.version = 'Xoshiro128** 1.0';
	random.seed = actual_seed;

	return random;
};

/** One step of SplitMix32: a mixed `value`, and the `state` to pass to the next step. */
const splitmix32_next = (prev_state: number): { value: number; state: number } => {
	const next_state = (prev_state + 0x9e3779b9) | 0;
	let z = next_state;
	z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
	z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
	return { value: (z ^ (z >>> 16)) >>> 0, state: next_state };
};

const rotl = (x: number, k: number): number => (x << k) | (x >>> (32 - k));
