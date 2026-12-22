/**
 * Alea, a seedable pseudo-random number generator by Johannes Baagøe that takes strings and
 * several seeds (`create_random_alea('my', 3, 'seeds')`). For one numeric seed prefer
 * `create_random_xoshiro`, which is faster.
 *
 * `npm run benchmark:random` compares its speed with `Math.random` and others, and
 * `npm run benchmark:random_quality` its distribution.
 *
 * @see https://github.com/nquinlan/better-random-numbers-for-javascript-mirror
 *
 * @module
 */

/*

Copyright (C) 2010 by Johannes Baagøe <baagoe@baagoe.org>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

*/

/** A generator, which returns a number in [0, 1) with 32 bits of precision when called. */
export interface RandomAlea {
	(): number;
	/** Returns an integer in [0, 2^32). */
	uint32: () => number;
	/** Returns a number in [0, 1) with 53 bits of precision, from two steps of the generator. */
	fract53: () => number;
	version: string;
	/** The seeds as passed, or the time that stood in for them. */
	seeds: Array<unknown>;
}

/**
 * Creates a generator whose sequence the seeds decide, in order. Not for security: use
 * `crypto.getRandomValues` there.
 *
 * @param seed - each is converted to a string, so `1` and `'1'` give the same sequence, and so do
 * `{a: 1}` and `{b: 2}`. With no arguments the seed is `Date.now()`, but an explicit `undefined` is
 * the seed `'undefined'`.
 */
export const create_random_alea = (...seed: Array<unknown>): RandomAlea => {
	let s0 = 0;
	let s1 = 0;
	let s2 = 0;
	let c = 1;

	const seeds = seed.length ? seed : [Date.now()];
	let mash: Mash | null = masher();
	s0 = mash(' ');
	s1 = mash(' ');
	s2 = mash(' ');

	for (const s of seeds) {
		s0 -= mash(s);
		if (s0 < 0) s0 += 1;
		s1 -= mash(s);
		if (s1 < 0) s1 += 1;
		s2 -= mash(s);
		if (s2 < 0) s2 += 1;
	}
	mash = null;

	const random: RandomAlea = (): number => {
		const t = 2091639 * s0 + c * 2.3283064365386963e-10; // 2^-32
		s0 = s1;
		s1 = s2;
		return (s2 = t - (c = t | 0));
	};
	random.uint32 = (): number => {
		return random() * 0x100000000; // 2^32
	};
	random.fract53 = (): number => {
		return random() + ((random() * 0x200000) | 0) * 1.1102230246251565e-16; // 2^-53
	};
	random.version = 'Alea 0.9';
	random.seeds = seeds;
	return random;
};

type Mash = (data: any) => number;

/**
 * @source https://github.com/nquinlan/better-random-numbers-for-javascript-mirror
 * @copyright Johannes Baagøe <baagoe@baagoe.com>, 2010
 */
const masher = (): Mash => {
	let n = 0xefc8249d;
	return (data) => {
		const d = data + '';
		for (let i = 0; i < d.length; i++) {
			n += d.charCodeAt(i);
			let h = 0.02519603282416938 * n;
			n = h >>> 0;
			h -= n;
			h *= n;
			n = h >>> 0;
			h -= n;
			n += h * 0x100000000; // 2^32
		}
		return (n >>> 0) * 2.3283064365386963e-10; // 2^-32
	};
};
