import { count_iterator } from './iterator.ts';

/**
 * Truncates a string to `maxLength` UTF-16 code units, counting the `suffix` it adds when it
 * cuts. Returns an empty string when `suffix` is longer than `maxLength`, even if `str` fits.
 */
export const truncate = (str: string, maxLength: number, suffix = '...'): string => {
	if (maxLength < suffix.length) return '';
	if (str.length > maxLength) {
		return str.substring(0, maxLength - suffix.length) + suffix;
	}
	return str;
};

/** Removes `stripped` from the start of `source`, once, if it's there. */
export const strip_start = (source: string, stripped: string): string => {
	if (!stripped || !source.startsWith(stripped)) return source;
	return source.substring(stripped.length);
};

/** Removes `stripped` from the end of `source`, once, if it's there. */
export const strip_end = (source: string, stripped: string): string => {
	if (!stripped || !source.endsWith(stripped)) return source;
	return source.substring(0, source.length - stripped.length);
};

/**
 * Removes the first `stripped` in `source` and everything after it. Returns `source` unchanged
 * when it isn't there.
 */
export const strip_after = (source: string, stripped: string): string => {
	if (!stripped) return source;
	const idx = source.indexOf(stripped);
	if (idx === -1) return source;
	return source.substring(0, idx);
};

/**
 * Removes the first `stripped` in `source` and everything before it. Returns `source` unchanged
 * when it isn't there.
 */
export const strip_before = (source: string, stripped: string): string => {
	if (!stripped) return source;
	const idx = source.indexOf(stripped);
	if (idx === -1) return source;
	return source.substring(idx + stripped.length);
};

/** Adds `ensured` to the start of `source` unless `source` already starts with it. */
export const ensure_start = (source: string, ensured: string): string => {
	if (source.startsWith(ensured)) return source;
	return ensured + source;
};

/** Adds `ensured` to the end of `source` unless `source` already ends with it. */
export const ensure_end = (source: string, ensured: string): string => {
	if (source.endsWith(ensured)) return source;
	return source + ensured;
};

/**
 * Trims every line, so relative indentation is lost too. Empty lines are removed, but a line of
 * only whitespace stays, as an empty line.
 */
export const deindent = (str: string): string =>
	str
		.split('\n')
		.filter(Boolean)
		.map((s) => s.trim())
		.join('\n');

/** Returns an empty string when `count` is 1, and `suffix` for anything else, `null` included. */
export const plural = (count: number | undefined | null, suffix = 's'): string =>
	count === 1 ? '' : suffix;

/** Returns the count of graphemes in a string, the individually rendered characters. */
export const count_graphemes = (str: string): number =>
	count_iterator(new Intl.Segmenter().segment(str));

/**
 * Strips the ANSI escape sequences made of `ESC[`, digits and semicolons, and a letter, which
 * covers the usual colors and styles. Others are left in, such as an OSC 8 hyperlink.
 */
export const strip_ansi = (str: string): string => str.replaceAll(/\x1B\[[0-9;]*[a-zA-Z]/g, ''); // eslint-disable-line no-control-regex

/**
 * Stringifies a value like `JSON.stringify`, but a bigint gets an `n` suffix, like `1n`, and a value that
 * `JSON.stringify` returns `undefined` for, such as a function, becomes `String(value)`. Only
 * the value itself is handled this way: a bigint inside an object still throws.
 *
 * @see https://2ality.com/2025/04/stringification-javascript.html
 */
export const stringify = (value: unknown): string =>
	typeof value === 'bigint' ? value + 'n' : (JSON.stringify(value) ?? String(value));

/**
 * Estimates how many columns a string takes in a terminal. The sequences that `strip_ansi`
 * removes take 0, as do newlines and other control characters, and a tab takes 4.
 *
 * It's a rough guess for the rest. The main block of CJK ideographs, the symbols from U+2600
 * to U+27BF, and any grapheme of more than one UTF-16 code unit take 2, which covers most
 * emoji. Everything else takes 1. So kana, hangul, fullwidth forms, and "⭐" are counted too
 * narrow, and "✓" and a letter with a combining accent too wide.
 */
export const string_display_width = (str: string): number => {
	// Strip ANSI codes first (they have 0 display width)
	const clean = strip_ansi(str);

	let width = 0;
	const segmenter = new Intl.Segmenter();
	for (const { segment } of segmenter.segment(clean)) {
		const code = segment.codePointAt(0)!;

		// Handle control characters
		if (code === 0x09) {
			// Tab = 4 columns
			width += 4;
			continue;
		}
		if (code < 0x20 || (code >= 0x7f && code < 0xa0)) {
			// Other control characters (including newline) = 0 width
			continue;
		}

		// Emoji and other wide characters (rough heuristic)
		// - Most emoji are in range 0x1F300-0x1FAFF
		// - Some are in 0x2600-0x27BF (misc symbols)
		// - CJK characters 0x4E00-0x9FFF also double-width
		// - Grapheme clusters with multiple code points (like ZWJ sequences) are typically emoji
		if (
			segment.length > 1 || // More than one UTF-16 code unit (astral characters, ZWJ sequences)
			(code >= 0x1f300 && code <= 0x1faff) ||
			(code >= 0x2600 && code <= 0x27bf) ||
			(code >= 0x1f600 && code <= 0x1f64f) ||
			(code >= 0x1f680 && code <= 0x1f6ff) ||
			(code >= 0x4e00 && code <= 0x9fff) // CJK
		) {
			width += 2;
		} else {
			width += 1;
		}
	}
	return width;
};

/**
 * Pads a string with spaces to `target_width` columns, as `string_display_width` counts them.
 * A wider string is returned as is.
 *
 * @param align - the side the text sits on, so `'left'` pads on the right
 */
export const pad_width = (
	str: string,
	target_width: number,
	align: 'left' | 'right' = 'left'
): string => {
	const current_width = string_display_width(str);
	const padding = Math.max(0, target_width - current_width);
	if (align === 'left') {
		return str + ' '.repeat(padding);
	} else {
		return ' '.repeat(padding) + str;
	}
};

/** Calculates the Levenshtein distance between two strings, in UTF-16 code units. */
export const levenshtein_distance = (a: string, b: string): number => {
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;
	if (a === b) return 0;

	// Use shorter string for rows to minimize space
	const a_shorter = a.length <= b.length;
	const short = a_shorter ? a : b;
	const long = a_shorter ? b : a;
	const short_len = short.length;
	const long_len = long.length;

	// Only need two rows: previous and current
	let prev = new Uint16Array(short_len + 1);
	let curr = new Uint16Array(short_len + 1);

	// Initialize first row
	for (let j = 0; j <= short_len; j++) {
		prev[j] = j;
	}

	for (let i = 1; i <= long_len; i++) {
		curr[0] = i;
		const long_char = long.charCodeAt(i - 1);
		for (let j = 1; j <= short_len; j++) {
			if (long_char === short.charCodeAt(j - 1)) {
				curr[j] = prev[j - 1]!;
			} else {
				curr[j] = 1 + Math.min(prev[j - 1]!, prev[j]!, curr[j - 1]!);
			}
		}
		[prev, curr] = [curr, prev];
	}

	return prev[short_len]!;
};

/** Escapes a string for use inside a single-quoted JS string literal. */
export const escape_js_string = (value: string): string =>
	value.replace(/[\\'\n\r\u2028\u2029]/g, (ch) => {
		switch (ch) {
			case '\\':
				return '\\\\';
			case "'":
				return "\\'";
			case '\n':
				return '\\n';
			case '\r':
				return '\\r';
			case '\u2028':
				return '\\u2028';
			case '\u2029':
				return '\\u2029';
			default:
				return ch;
		}
	});

/** Checks if content appears to be binary, by a null character in its first 8192 characters. */
export const string_is_binary = (content: string): boolean => content.slice(0, 8192).includes('\0');
