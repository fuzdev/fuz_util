/**
 * Fractional indexing: string keys for an ordered list, where an insert takes a key between its
 * neighbors' and leaves the others as they are.
 *
 * Keys are base62 fractions and sort by code unit. Compare them with `<`, or bytewise in a
 * database (`COLLATE "C"` in Postgres): `localeCompare` and locale collations order them
 * differently.
 *
 * Two clients inserting at the same place at once can generate the same key. Jitter makes that
 * rare without ruling it out, so a store that clients share needs a unique constraint on the list
 * and the key. On a conflict, generate again from the current neighbors.
 *
 * No generated key ends in `'0'`. Nothing sorts between `x` and `x0`, so such a key could leave a
 * gap that no key fits.
 *
 * The Rust `fuz_sys::fractional_index` generates the keys that `{jitter: false}` does here. A
 * change to which key is picked, or to the length cap, has to land in both.
 *
 * @module
 */

/** Base62 alphabet, monotonic in lex order: digits, then upper, then lower. */
export const FRACTIONAL_INDEX_ALPHABET =
	'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const ALPHABET_LEN = FRACTIONAL_INDEX_ALPHABET.length;
const FIRST_DIGIT = FRACTIONAL_INDEX_ALPHABET[0]!; // '0'
/** The alphabet's middle digit, `'V'`. */
const MID_DIGIT = FRACTIONAL_INDEX_ALPHABET[Math.floor(ALPHABET_LEN / 2)]!;
const LAST_DIGIT = FRACTIONAL_INDEX_ALPHABET[ALPHABET_LEN - 1]!; // 'z'

/**
 * The most digits in a counter of `step_counter`. A counter of three digits takes about 230,000
 * steps before the key grows by a digit. A wider one adds more digits at once, so it needs more
 * room below `FRACTIONAL_INDEX_LENGTH_MAX`.
 */
const COUNTER_WIDTH_MAX = 3;

/**
 * The grammar of a key: one or more base62 digits. It is looser than what the generators emit, so
 * that keys from another encoder pass: it allows a trailing `'0'`, and it doesn't check the length
 * (`FRACTIONAL_INDEX_LENGTH_MAX`).
 */
export const FRACTIONAL_INDEX_REGEX = /^[0-9A-Za-z]+$/;

/**
 * The most characters a bound or a generated key can have. The generators throw past it. The
 * algorithm needs no limit: the cap bounds what a client can make a server store.
 *
 * A list can reach it after about 400 inserts that narrow one gap from both sides. Inserts at one
 * end, or always right after or right before the same item, hardly lengthen keys: 300,000 of them
 * add about 10 characters at most. A new key can be a few characters longer than its bounds, so a
 * list that already has keys near the cap can reach it at once. To shorten a list's keys, replace
 * them all with `fractional_indices_between(null, null, n)`.
 */
export const FRACTIONAL_INDEX_LENGTH_MAX = 200;

const digit_index = (ch: string): number => {
	const i = FRACTIONAL_INDEX_ALPHABET.indexOf(ch);
	if (i === -1) throw new Error(`fractional_index: invalid digit ${JSON.stringify(ch)}`);
	return i;
};

const validate_bound = (label: string, value: string): void => {
	if (!FRACTIONAL_INDEX_REGEX.test(value)) {
		throw new Error(
			`fractional_index: ${label} must match alphabet (got ${JSON.stringify(value)})`
		);
	}
	if (value.length > FRACTIONAL_INDEX_LENGTH_MAX) {
		throw new Error(
			`fractional_index: ${label} exceeds length cap (${value.length} > ${
				FRACTIONAL_INDEX_LENGTH_MAX
			})`
		);
	}
};

const validate_bracket = (a: string | null, b: string | null): void => {
	if (a !== null) validate_bound('a', a);
	if (b !== null) validate_bound('b', b);
	if (a !== null && b !== null && a >= b) {
		throw new Error(
			`fractional_index: bracket invalid (${JSON.stringify(a)} >= ${JSON.stringify(b)})`
		);
	}
};

/**
 * Random digits added to a key, before trailing `'0'`s are stripped. With three, two clients
 * splitting the same gap have a 1 in 62^3 (238,328) chance of generating the same key.
 */
const JITTER_LEN = 3;

/**
 * Random digits with any trailing `'0'`s stripped, so that the key doesn't end in one. Empty when
 * every digit drawn is `'0'`, which leaves the key without jitter.
 */
const jitter_suffix = (random: () => number): string => {
	let out = '';
	for (let i = 0; i < JITTER_LEN; i++) {
		// Clamp both ends, and take `NaN` as 0, so a misbehaving callback
		// can't index past the alphabet and silently emit
		// `'undefined'` into a wire-grammar string. `Math.random` and
		// `create_random_xoshiro` honor [0, 1), so the clamp is
		// defense-in-depth for injected callbacks.
		const idx = Math.max(0, Math.min(Math.floor(random() * ALPHABET_LEN) || 0, ALPHABET_LEN - 1));
		out += FRACTIONAL_INDEX_ALPHABET[idx];
	}
	let end = out.length;
	while (end > 0 && out[end - 1] === FIRST_DIGIT) end--;
	return out.slice(0, end);
};

export interface FractionalIndexOptions {
	/**
	 * Whether to add random digits to each key, so that clients inserting at the same place rarely
	 * generate the same one. Set it to `false` for reproducible keys, as in a seeder or a fixture.
	 * @default true
	 */
	jitter?: boolean;

	/**
	 * The source of the jitter, which returns a number in `[0, 1)`. A seeded one makes keys that
	 * have jitter and are reproducible.
	 * @default Math.random
	 */
	random?: () => number;
}

/**
 * A key that sorts strictly between `a` and `b`, with jitter unless `options.jitter` is `false`.
 *
 * A `null` bound is open: `(last, null)` appends, `(null, first)` prepends, and `(null, null)` is
 * for an empty list. For several keys at once use `fractional_indices_between`. Repeated calls
 * with the same bounds return unordered keys, or the same key each time when `jitter` is `false`.
 *
 * @throws Error if a bound isn't a key or is over `FRACTIONAL_INDEX_LENGTH_MAX`, if `a >= b`, if
 * the generated key would be over that cap, or if no key fits. That happens only below a `b`
 * ending in `'0'`, as in `('a', 'a0')`, which no key made here does.
 */
export const fractional_index_between = (
	a: string | null,
	b: string | null,
	options?: FractionalIndexOptions
): string => {
	const { jitter = true, random = Math.random } = options ?? {};
	validate_bracket(a, b);
	const base = mid_between(a, b);
	const suffix = jitter ? jitter_suffix(random) : '';
	const result = suffix === '' ? base : base + suffix;
	// bounds near the cap can push a generated key over it
	if (result.length > FRACTIONAL_INDEX_LENGTH_MAX) {
		throw new Error(
			`fractional_index: generated key exceeds length cap (${result.length} > ${
				FRACTIONAL_INDEX_LENGTH_MAX
			}); bounds too long to fit a key under it`
		);
	}
	return result;
};

/**
 * `n` keys in increasing order, all strictly between `a` and `b`, made by recursive bisection.
 *
 * @throws Error if `n` is negative or not an integer, and wherever `fractional_index_between`
 * does. With an `n` of 0 the bounds are still checked, but not whether a key fits between them.
 */
export const fractional_indices_between = (
	a: string | null,
	b: string | null,
	n: number,
	options?: FractionalIndexOptions
): Array<string> => {
	if (n < 0 || !Number.isInteger(n)) {
		throw new Error(`fractional_index: n must be a non-negative integer (got ${n})`);
	}
	// before the return, so a bad bound throws even when `n` is 0
	validate_bracket(a, b);
	if (n === 0) return [];
	const out: Array<string> = [];
	emit_n(a, b, n, out, options);
	return out;
};

const emit_n = (
	a: string | null,
	b: string | null,
	n: number,
	out: Array<string>,
	options: FractionalIndexOptions | undefined
): void => {
	if (n === 0) return;
	const mid = fractional_index_between(a, b, options);
	if (n === 1) {
		out.push(mid);
		return;
	}
	const left = Math.floor(n / 2);
	emit_n(a, mid, left, out, options);
	out.push(mid);
	emit_n(mid, b, n - left - 1, out, options);
};

/**
 * The key before jitter. Often it isn't a midpoint but a single step from a bound, as when the
 * other side is open.
 */
const mid_between = (a: string | null, b: string | null): string => {
	if (a === null && b === null) return MID_DIGIT;
	if (a === null) return smaller_than(b!);
	if (b === null) return larger_than(a);
	return strict_between(a, b);
};

/**
 * Steps `key` up or down past its end. What it returns stays on that side of `key` whatever digits
 * are added to it, and doesn't end in `'0'`.
 *
 * `key` is read as a run of `'z'`s going up, or of `'0'`s going down, and then a counter, one digit
 * wider than the run is long, up to `COUNTER_WIDTH_MAX`. So going up from `'V'` gives `'W'` …
 * `'y'`, `'z01'` … `'zyz'`, `'zz001'`, and going down gives `'U'` … `'1'`, `'0zz'` … `'011'`,
 * `'00zzz'`. Digits past the counter are dropped, or each call's jitter would carry into the next,
 * and missing ones count as `'0'`.
 *
 * Going down, `key` needs a digit other than `'0'`.
 */
const step_counter = (key: string, up: boolean): string => {
	const run_digit = up ? LAST_DIGIT : FIRST_DIGIT;
	let i = 0;
	while (key[i] === run_digit) i++;
	const run = key.slice(0, i);
	const width = Math.min(i + 1, COUNTER_WIDTH_MAX);
	let n = 0;
	for (const digit of key.slice(i, i + width).padEnd(width, FIRST_DIGIT)) {
		n = n * ALPHABET_LEN + digit_index(digit);
	}
	const step = (value: number): number => (up ? value + 1 : Math.max(value - 1, 0));
	n = step(n);
	// Skip a counter that ends in '0'. Stripping the '0' would leave a prefix of the counter, which
	// going down can sort above `key` once jitter is added.
	if (n % ALPHABET_LEN === 0) n = step(n);
	let counter = '';
	for (let j = 0; j < width; j++) {
		counter = FRACTIONAL_INDEX_ALPHABET[n % ALPHABET_LEN]! + counter;
		n = Math.floor(n / ALPHABET_LEN);
	}
	if (counter[0] !== run_digit) return run + counter;
	// Used up: it would read as a longer run, so start that run's counter.
	const next_width = Math.min(width + 1, COUNTER_WIDTH_MAX);
	return (
		run + run_digit + (up ? '1'.padStart(next_width, FIRST_DIGIT) : LAST_DIGIT.repeat(next_width))
	);
};

/**
 * A key that sorts below `b` and keeps its first `start_j` digits, or `null` when every digit
 * after those is `'0'` and none fits.
 */
const step_below = (b: string, start_j: number): string | null => {
	let j = start_j;
	while (j < b.length && b[j] === FIRST_DIGIT) j++;
	if (j === b.length) return null;
	return b.slice(0, start_j) + step_counter(b.slice(start_j), false);
};

const smaller_than = (b: string): string => {
	const result = step_below(b, 0);
	if (result === null) {
		throw new Error(
			`fractional_index: smaller_than(${JSON.stringify(b)}) requires unbounded-prepend support`
		);
	}
	return result;
};

/**
 * A key that sorts above `a`, which can be empty. It isn't the smallest such key: `'V'` gives
 * `'W'`, though `'V1'` also sorts above it.
 */
const larger_than = (a: string): string => (a === '' ? MID_DIGIT : step_counter(a, true));

/** Assumes that `a < b`. */
const strict_between = (a: string, b: string): string => {
	let i = 0;
	while (i < a.length && i < b.length && a[i] === b[i]) i++;

	if (i === a.length) {
		// `a` is a strict prefix of `b` — extend `a` toward `b`.
		return between_prefix_and_extension(a, b, i);
	}

	const a_idx = digit_index(a[i]!);
	const b_idx = digit_index(b[i]!);
	if (b_idx - a_idx > 1) {
		const mid_idx = Math.floor((a_idx + b_idx) / 2);
		return a.slice(0, i) + FRACTIONAL_INDEX_ALPHABET[mid_idx];
	}
	// Gap === 1 (b_idx - a_idx === 1). Keep `a[i]` (the smaller divergent
	// digit) and extend `a`'s tail past i. Any extension keeps the result
	// < b (b's i-th digit is one greater) and > a (`larger_than` is strict).
	return a.slice(0, i + 1) + larger_than(a.slice(i + 1));
};

/**
 * For a `b` that starts with `a`, with `i` as `a.length`. The result keeps `a` as a proper
 * prefix, so it sorts above it.
 */
const between_prefix_and_extension = (a: string, b: string, i: number): string => {
	const result = step_below(b, i);
	if (result === null) {
		throw new Error(
			`fractional_index: strict_between(${JSON.stringify(a)}, ${JSON.stringify(b)}) gap too tight`
		);
	}
	return result;
};
