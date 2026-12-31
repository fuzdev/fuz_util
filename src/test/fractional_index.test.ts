import { describe, test, assert } from 'vitest';

import {
	FRACTIONAL_INDEX_ALPHABET,
	FRACTIONAL_INDEX_REGEX,
	FRACTIONAL_INDEX_LENGTH_MAX,
	fractional_index_between,
	fractional_indices_between
} from '#lib/fractional_index.ts';
import { random_int } from '#lib/random.ts';
import { create_random_xoshiro } from '#lib/random_xoshiro.ts';
import vectors from './fractional_index_vectors.json' with { type: 'json' };

/** Assert a generated key obeys the generator's emitted invariants. */
const assert_valid_key = (key: string): void => {
	assert.ok(key.length > 0, `non-empty: ${JSON.stringify(key)}`);
	assert.ok(FRACTIONAL_INDEX_REGEX.test(key), `alphabet: ${JSON.stringify(key)}`);
	assert.notStrictEqual(key[key.length - 1], '0', `no trailing 0: ${JSON.stringify(key)}`);
	assert.ok(key.length <= FRACTIONAL_INDEX_LENGTH_MAX, `under length cap: ${key.length}`);
};

describe('alphabet', () => {
	test('is base62, strictly increasing in lex order with no duplicate digits', () => {
		assert.strictEqual(FRACTIONAL_INDEX_ALPHABET.length, 62);
		for (let i = 1; i < FRACTIONAL_INDEX_ALPHABET.length; i++) {
			// strictly increasing (not just sorted) also rules out a repeated digit
			assert.ok(
				FRACTIONAL_INDEX_ALPHABET[i - 1]! < FRACTIONAL_INDEX_ALPHABET[i]!,
				`monotonic at ${i}: ${FRACTIONAL_INDEX_ALPHABET[i - 1]} < ${FRACTIONAL_INDEX_ALPHABET[i]}`
			);
		}
	});
});

describe('fractional_index_between — deterministic mids (no jitter)', () => {
	test('(null, null) → alphabet midpoint V', () => {
		assert.strictEqual(fractional_index_between(null, null, { jitter: false }), 'V');
	});

	test('(a, null) bumps one step above a', () => {
		assert.strictEqual(fractional_index_between('V', null, { jitter: false }), 'W');
	});

	test('(null, b) steps one below b', () => {
		assert.strictEqual(fractional_index_between(null, 'V', { jitter: false }), 'U');
	});

	test('a key always lands strictly between its bounds', () => {
		const brackets: Array<[string, string]> = [
			['a', 'b'],
			['1', '2'],
			['A', 'z'],
			['aa', 'ab'],
			['abc', 'abd'],
			['V', 'W']
		];
		for (const [a, b] of brackets) {
			const mid = fractional_index_between(a, b, { jitter: false });
			assert.ok(a < mid, `${JSON.stringify(a)} < ${JSON.stringify(mid)}`);
			assert.ok(mid < b, `${JSON.stringify(mid)} < ${JSON.stringify(b)}`);
			assert_valid_key(mid);
		}
	});

	test('larger_than extends when a is all-z', () => {
		const k = fractional_index_between('z', null, { jitter: false });
		assert.ok('z' < k);
		assert_valid_key(k);
	});

	test('exact deterministic outputs for representative bracket shapes', () => {
		// Regression pins on the four mid_between branches. Changing the
		// alphabet midpoint or step strategy should fail here loudly.
		const cases: Array<[string | null, string | null, string]> = [
			[null, null, 'V'], // both open → alphabet midpoint
			['V', null, 'W'], // open upper → single-step bump
			[null, 'V', 'U'], // open lower → single-step decrement
			['1', '3', '2'], // gap ≥ 2 → numeric midpoint digit
			['a', 'b', 'aV'], // gap === 1 → keep `a[i]`, extend with mid
			['1', '2', '1V'], // gap === 1 across digit tier
			['a', 'aa', 'aZ'] // `a` is a strict prefix of `b` → step below b
		];
		for (const [a, b, expected] of cases) {
			assert.strictEqual(
				fractional_index_between(a, b, { jitter: false }),
				expected,
				`(${JSON.stringify(a)}, ${JSON.stringify(b)})`
			);
		}
	});

	test('is deterministic for a fixed bracket and random source', () => {
		assert.strictEqual(
			fractional_index_between('a', 'z', { jitter: false }),
			fractional_index_between('a', 'z', { jitter: false })
		);
	});

	test('a key can land exactly at the cap, and one digit more throws', () => {
		// A step past `'z'`s adds a counter of three digits: 197 extend to 200 (≤ cap),
		// and 198 would extend to 201.
		const near = 'z'.repeat(FRACTIONAL_INDEX_LENGTH_MAX - 3);
		const k = fractional_index_between(near, null, { jitter: false });
		assert.strictEqual(k.length, FRACTIONAL_INDEX_LENGTH_MAX);
		assert.ok(near < k);
		assert_valid_key(k);
		assert.throws(
			() => fractional_index_between(near + 'z', null, { jitter: false }),
			/generated key exceeds length cap \(201 > 200\)/
		);
	});
});

describe('fractional_index_between — invariant violations throw', () => {
	test('inverted bracket (a >= b)', () => {
		assert.throws(() => fractional_index_between('b', 'a', { jitter: false }));
		assert.throws(() => fractional_index_between('m', 'm', { jitter: false }));
	});

	test('non-alphabet bound', () => {
		assert.throws(() => fractional_index_between('a-b', null, { jitter: false }));
		assert.throws(() => fractional_index_between(null, '!!', { jitter: false }));
	});

	test('over-length bound', () => {
		const huge = 'a'.repeat(FRACTIONAL_INDEX_LENGTH_MAX + 1);
		assert.throws(() => fractional_index_between(huge, null, { jitter: false }));
	});

	test('throws when bounds are too long to fit a key under the cap', () => {
		// An at-cap all-'z' lower bound forces `larger_than` to extend it,
		// pushing the generated key over the cap. The output check
		// fails fast here rather than emitting a key the wire would reject.
		const at_cap = 'z'.repeat(FRACTIONAL_INDEX_LENGTH_MAX);
		assert.throws(
			() => fractional_index_between(at_cap, null, { jitter: false }),
			/generated key exceeds length cap/
		);
	});

	test('unbounded prepend below an all-zero bound', () => {
		assert.throws(
			() => fractional_index_between(null, '0', { jitter: false }),
			/unbounded-prepend/
		);
	});

	test('structurally too-tight gap (b = a + "0…")', () => {
		assert.throws(() => fractional_index_between('a', 'a0', { jitter: false }), /too tight/);
	});
});

describe('jitter', () => {
	test('jittered keys remain valid and strictly between bounds', () => {
		// A real-ish source: many distinct samples, none ≥ 1.
		let seed = 0.123456789;
		const random = (): number => {
			seed = (seed * 9301 + 0.49297) % 1;
			return seed;
		};
		for (let i = 0; i < 200; i++) {
			const k = fractional_index_between('a', 'b', { random });
			assert.ok('a' < k && k < 'b', JSON.stringify(k));
			assert_valid_key(k);
		}
	});

	test('a callback returning ≥ 1.0 cannot index past the alphabet', () => {
		// Defense-in-depth clamp: a misbehaving source must not emit "undefined".
		const k = fractional_index_between('a', 'b', { random: () => 1.5 });
		assert.ok('a' < k && k < 'b');
		assert_valid_key(k);
	});

	test('a callback returning < 0 cannot index before the alphabet', () => {
		// The lower-end twin of the clamp above — a negative sample must not
		// index `alphabet[-n]` and splice "undefined" into the key.
		const k = fractional_index_between('a', 'b', { random: () => -0.5 });
		assert.ok('a' < k && k < 'b');
		assert_valid_key(k);
		assert.ok(!k.includes('undefined'), JSON.stringify(k));
	});

	test('a callback returning `NaN` adds the digit of 0', () => {
		const k = fractional_index_between('a', 'b', { random: () => NaN });
		assert.strictEqual(k, fractional_index_between('a', 'b', { random: () => 0 }));
	});

	test('defaults to Math.random when no source is injected (production path)', () => {
		// Every other test injects a source, so the default-parameter branch
		// is otherwise uncovered. Between-ness holds for any sample in [0, 1).
		for (let i = 0; i < 50; i++) {
			const k = fractional_index_between('a', 'b');
			assert.ok('a' < k && k < 'b', JSON.stringify(k));
			assert_valid_key(k);
		}
	});

	test('jitter is on by default, so repeated calls diverge', () => {
		// The default must stay jittered: a caller that omits options is the
		// concurrent-client path and relies on the widened keyspace.
		const keys = new Set(Array.from({ length: 50 }, () => fractional_index_between('a', 'b')));
		assert.ok(keys.size > 1, `expected jittered spread, got ${keys.size} distinct`);
	});

	test('`{jitter: false}` is reproducible and ignores `random`', () => {
		// The bare mid is the cross-language contract — it must not depend on
		// the random source at all, however misbehaved.
		const bare = fractional_index_between('a', 'b', { jitter: false });
		assert.strictEqual(fractional_index_between('a', 'b', { jitter: false }), bare);
		assert.strictEqual(
			fractional_index_between('a', 'b', { jitter: false, random: () => 0.99 }),
			bare
		);
		assert_valid_key(bare);
	});
});

describe('fractional_indices_between', () => {
	test('n = 0 yields the empty array', () => {
		assert.deepStrictEqual(fractional_indices_between(null, null, 0, { jitter: false }), []);
	});

	test('n = 0 still validates bracket structure but not gap feasibility', () => {
		// An inverted bracket is structurally invalid → always an error, even
		// at n=0 (consistent with `fractional_index_between`).
		assert.throws(() => fractional_indices_between('b', 'a', 0, { jitter: false }));
		// A too-tight gap is generative feasibility, not structure; n=0
		// generates nothing, so it short-circuits to [] without surfacing it.
		assert.deepStrictEqual(fractional_indices_between('a', 'a0', 0, { jitter: false }), []);
	});

	test('n = 1 yields a single key, the bare deterministic mid', () => {
		assert.deepStrictEqual(fractional_indices_between(null, null, 1, { jitter: false }), ['V']);
	});

	test('produces the expected deterministic bisection for (null,null,3)', () => {
		assert.deepStrictEqual(fractional_indices_between(null, null, 3, { jitter: false }), [
			'U',
			'V',
			'W'
		]);
	});

	test('every key lands strictly inside a closed bracket', () => {
		const keys = fractional_indices_between('a', 'z', 16, { jitter: false });
		assert.strictEqual(keys.length, 16);
		assert.ok('a' < keys[0]!, `first > a: ${keys[0]}`);
		assert.ok(keys[keys.length - 1]! < 'z', `last < b: ${keys[keys.length - 1]}`);
		for (const k of keys) assert_valid_key(k);
		for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1]! < keys[i]!);
	});

	test('output is strictly increasing and all keys valid (no jitter)', () => {
		const keys = fractional_indices_between(null, null, 25, { jitter: false });
		assert.strictEqual(keys.length, 25);
		for (const k of keys) assert_valid_key(k);
		for (let i = 1; i < keys.length; i++) {
			assert.ok(keys[i - 1]! < keys[i]!, `${keys[i - 1]} < ${keys[i]}`);
		}
	});

	test('output is strictly increasing with jitter too', () => {
		let seed = 0.314159;
		const random = (): number => {
			seed = (seed * 7919 + 0.271828) % 1;
			return seed;
		};
		const keys = fractional_indices_between('a', 'z', 50, { random });
		assert.strictEqual(keys.length, 50);
		const sorted = [...keys].sort();
		assert.deepStrictEqual(keys, sorted, 'monotonic');
		assert.strictEqual(new Set(keys).size, keys.length, 'no duplicates');
	});

	test('defaults to Math.random when no source is injected (production path)', () => {
		const keys = fractional_indices_between('a', 'z', 20);
		assert.strictEqual(keys.length, 20);
		for (const k of keys) assert_valid_key(k);
		for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1]! < keys[i]!);
		assert.strictEqual(new Set(keys).size, keys.length, 'no duplicates');
	});

	test('rejects negative / non-integer n', () => {
		assert.throws(() => fractional_indices_between(null, null, -1, { jitter: false }));
		assert.throws(() => fractional_indices_between(null, null, 2.5, { jitter: false }));
	});

	test('atomic: a too-tight initial bracket throws (no partial array)', () => {
		assert.throws(() => fractional_indices_between('a', 'a0', 4, { jitter: false }));
	});
});

describe('sequential insert stress — keys stay ordered and bounded', () => {
	test('repeated back-insert (append at the end)', () => {
		let prev: string | null = null;
		const keys: Array<string> = [];
		for (let i = 0; i < 500; i++) {
			const k = fractional_index_between(prev, null, { jitter: false });
			if (prev !== null) assert.ok(prev < k);
			assert_valid_key(k);
			keys.push(k);
			prev = k;
		}
		assert.deepStrictEqual([...keys].sort(), keys);
	});

	test('repeated front-insert (prepend at the head)', () => {
		let next: string | null = 'V'; // start above the all-zero floor
		const keys: Array<string> = [];
		for (let i = 0; i < 300; i++) {
			const k = fractional_index_between(null, next, { jitter: false });
			assert.ok(k < next);
			assert_valid_key(k);
			keys.unshift(k);
			next = k;
		}
		assert.deepStrictEqual([...keys].sort(), keys);
	});

	test('repeated middle-insert (always split the current first gap)', () => {
		// Keep inserting between the fixed lower bound and the most-recent key,
		// so the gap shrinks every step and the algorithm must extend length
		// monotonically.
		let next = 'b';
		for (let i = 0; i < 200; i++) {
			const k = fractional_index_between('a', next, { jitter: false });
			assert.ok('a' < k && k < next, `${JSON.stringify(k)} in (a, ${JSON.stringify(next)})`);
			assert_valid_key(k);
			next = k;
		}
	});
});

describe('growth at one end', () => {
	const ends: Array<[label: string, a: string | null, b: string | null, up: boolean]> = [
		['append', null, null, true],
		['prepend', null, null, false],
		['right after an item', 'a', 'b', false],
		['right before an item', 'a', 'b', true]
	];
	for (const jitter of [false, true]) {
		test.each(ends)(`%s keeps keys short, jitter ${jitter}`, (_label, first_a, first_b, up) => {
			const random = create_random_xoshiro(1);
			let a = first_a;
			let b = first_b;
			let longest = 0;
			for (let i = 0; i < 10_000; i++) {
				const k = fractional_index_between(a, b, { jitter, random });
				if ((a !== null && a >= k) || (b !== null && k >= b)) {
					assert.fail(`${k} is not between ${a} and ${b}`);
				}
				longest = Math.max(longest, k.length);
				if (up) a = k;
				else b = k;
			}
			assert.isAtMost(longest, jitter ? 9 : 6);
		});
	}

	test('a list with long keys grows by a few characters', () => {
		for (const [first_a, first_b] of [
			['z'.repeat(160) + 'V8k', null],
			[null, '0'.repeat(160) + 'V8k']
		] as const) {
			let a: string | null = first_a;
			let b: string | null = first_b;
			for (let i = 0; i < 1000; i++) {
				const k = fractional_index_between(a, b, { jitter: false });
				assert.ok((a === null || a < k) && (b === null || k < b));
				assert.isAtMost(k.length, 164);
				if (first_a === null) b = k;
				else a = k;
			}
		}
	});
});

describe('every bracket of short keys', () => {
	test('gives a key inside it whatever jitter is added, or throws when none fits', () => {
		// These digits are the ones next to a run and to a carry, and five of them reach a
		// counter of full width.
		const keys: Array<string> = [];
		let last = [''];
		for (let i = 0; i < 5; i++) {
			last = last.flatMap((k) => ['0', '1', 'y', 'z'].map((digit) => k + digit));
			keys.push(...last);
		}
		keys.sort();
		const failures: Array<string> = [];
		const check = (a: string | null, b: string | null): void => {
			// the one shape that no key fits: all `'0'`s between `a` and `b`
			const too_tight =
				b !== null && b.startsWith(a ?? '') && /^0*$/.test(b.slice(a === null ? 0 : a.length));
			let k: string;
			try {
				k = fractional_index_between(a, b, { jitter: false });
			} catch (_error) {
				if (!too_tight) failures.push(`(${a}, ${b}) throws`);
				return;
			}
			// Jitter adds at most `'zzz'`, and any other suffix sorts between that and none.
			if (
				too_tight ||
				k.endsWith('0') ||
				(a !== null && a >= k) ||
				(b !== null && k + 'zzz' >= b)
			) {
				failures.push(`(${a}, ${b}) gives ${k}`);
			}
		};
		check(null, null);
		for (let i = 0; i < keys.length; i++) {
			check(keys[i]!, null);
			check(null, keys[i]!);
			for (let j = i + 1; j < keys.length; j++) check(keys[i]!, keys[j]!);
		}
		assert.deepStrictEqual(failures.slice(0, 10), []);
	});
});

describe('random neighbor-insertion simulation', () => {
	test('inserting at random positions keeps the list globally ordered and unique', () => {
		// The gold-standard fractional-index property: build a list by
		// repeatedly inserting between actual neighbors at random positions,
		// then assert the array order equals lex order with no collisions.
		// With `{jitter: false}` and strict-between-neighbors inserts, every key is
		// distinct from all others by construction — so any duplicate or
		// out-of-order key is a real generator bug. No key ends in `'0'`, so
		// the tight-bracket and all-zero-prepend throws never fire.
		let s = 123456789;
		const rand_int = (n: number): number => {
			s = (s * 1103515245 + 12345) & 0x7fffffff;
			return s % n;
		};
		const keys: Array<string> = [];
		for (let i = 0; i < 500; i++) {
			const pos = keys.length === 0 ? 0 : rand_int(keys.length + 1);
			const a = pos === 0 ? null : keys[pos - 1]!;
			const b = pos === keys.length ? null : keys[pos]!;
			const k = fractional_index_between(a, b, { jitter: false });
			assert_valid_key(k);
			if (a !== null) assert.ok(a < k, `${JSON.stringify(a)} < ${JSON.stringify(k)}`);
			if (b !== null) assert.ok(k < b, `${JSON.stringify(k)} < ${JSON.stringify(b)}`);
			keys.splice(pos, 0, k);
		}
		assert.strictEqual(new Set(keys).size, keys.length, 'all keys unique');
		assert.deepStrictEqual(keys, [...keys].sort(), 'array order equals lex order');
	});

	test('same simulation holds under jitter', () => {
		// Jitter widens each slot; re-running the insertion walk with a live
		// random source must still yield a globally ordered, collision-free
		// list (collisions are astronomically unlikely at this scale).
		let s = 0.987654321;
		const random = (): number => {
			s = (s * 16807 + 0.123) % 1;
			return s;
		};
		let p = 12345;
		const rand_int = (n: number): number => {
			p = (p * 1103515245 + 12345) & 0x7fffffff;
			return p % n;
		};
		const keys: Array<string> = [];
		for (let i = 0; i < 500; i++) {
			const pos = keys.length === 0 ? 0 : rand_int(keys.length + 1);
			const a = pos === 0 ? null : keys[pos - 1]!;
			const b = pos === keys.length ? null : keys[pos]!;
			const k = fractional_index_between(a, b, { random });
			assert_valid_key(k);
			if (a !== null) assert.ok(a < k);
			if (b !== null) assert.ok(k < b);
			keys.splice(pos, 0, k);
		}
		assert.strictEqual(new Set(keys).size, keys.length, 'all keys unique');
		assert.deepStrictEqual(keys, [...keys].sort(), 'array order equals lex order');
	});
});

describe('keys made by another step', () => {
	// The generator once stepped a single digit after a run of `'z'`s or `'0'`s, and lists still
	// hold the keys it made: a run, one digit, then jitter.
	const stored = [
		'003rg7',
		'004kmU',
		'004lpul',
		'00BNRZd',
		'00JNUF',
		'00QoSn',
		'060zC',
		'0FnA4',
		'0P4Gw',
		'5cDa',
		'EO1g',
		'N6un',
		'WDjX',
		'gK9I',
		'oHMQ',
		'ws6o',
		'zh12hy',
		'zr3lh',
		'zzsYL',
		'zzzyWYV',
		'zzzzs284',
		'zzzzzIeYT',
		'zzzzzOnfZ',
		'zzzzzPLPU',
		'zzzzzQUZi'
	];

	test('new keys sort among them, at the ends and in every gap', () => {
		const random = create_random_xoshiro(2);
		const keys = [...stored];
		for (let i = 0; i < 5000; i++) {
			// a third of the inserts at each end, and a third anywhere
			const where = random_int(0, 2, random);
			const pos = where === 0 ? 0 : where === 1 ? keys.length : random_int(0, keys.length, random);
			keys.splice(
				pos,
				0,
				fractional_index_between(keys[pos - 1] ?? null, keys[pos] ?? null, { random })
			);
		}
		assert.deepStrictEqual(keys, [...keys].sort());
		assert.strictEqual(new Set(keys).size, keys.length);
		assert.deepStrictEqual(
			keys.filter((k) => stored.includes(k)),
			stored
		);
		for (const k of keys) assert_valid_key(k);
	});
});

describe('cross-language conformance vectors', () => {
	// `fractional_index_vectors.json` is duplicated byte-for-byte into
	// `fuz_sys/src/` (the Rust twin) and asserted there the same way. It is the
	// only thing that catches the two implementations agreeing with their own
	// unit suites while emitting *different* keys — the alphabet midpoint, the
	// bisection split, and the step-compactness choices are arbitrary-but-must-
	// match, and nothing else pins them together.
	test('bare keys match the shared vectors', () => {
		for (const { a, b, key } of vectors.between) {
			assert.strictEqual(
				fractional_index_between(a, b, { jitter: false }),
				key,
				`between(${JSON.stringify(a)}, ${JSON.stringify(b)})`
			);
		}
	});

	test('bare key runs match the shared vectors', () => {
		for (const { a, b, n, keys } of vectors.indices) {
			assert.deepStrictEqual(
				fractional_indices_between(a, b, n, { jitter: false }),
				keys,
				`indices(${JSON.stringify(a)}, ${JSON.stringify(b)}, ${n})`
			);
		}
	});
});
