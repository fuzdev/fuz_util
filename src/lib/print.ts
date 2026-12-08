import type { Timings } from './timings.ts';
import type { Logger } from './log.ts';

/**
 * A style name fuz_util prints with.
 */
export type StyleName = 'blue' | 'cyan' | 'gray' | 'green' | 'magenta' | 'red' | 'white' | 'yellow';

/**
 * Styles text for a terminal. `style_text_ansi` and Node's `util.styleText` are two.
 */
export type StyleText = (format: StyleName, text: string) => string;

// the SGR open code of each style, all closed by `STYLE_CLOSE`, the codes of Node's `inspect.colors`
const STYLE_OPEN: Record<StyleName, string> = {
	blue: '\u001b[34m',
	cyan: '\u001b[36m',
	gray: '\u001b[90m',
	green: '\u001b[32m',
	magenta: '\u001b[35m',
	red: '\u001b[31m',
	white: '\u001b[37m',
	yellow: '\u001b[33m'
};
// the default foreground
const STYLE_CLOSE = '\u001b[39m';

/**
 * Styles text with ANSI SGR codes whatever the output stream is, writing the bytes Node's
 * `util.styleText` writes with `validateStream: false`. A nested style's close followed by more
 * text re-opens `format`, so `style_text_ansi('red', 'a' + style_text_ansi('cyan', 'b') + 'c')`
 * colors `c` red again.
 *
 * It decides nothing about whether to color: pass it to `configure_print_colors` when coloring,
 * as decided by `log_colors_detect` or otherwise.
 *
 * @throws Error if `format` isn't a `StyleName`
 */
export const style_text_ansi: StyleText = (format, text) => {
	if (!Object.hasOwn(STYLE_OPEN, format)) throw new Error(`Unknown style: '${format}'`);
	const open = STYLE_OPEN[format];
	// each close but a final one re-opens this style, as Node's does
	const re_opened = text.endsWith(STYLE_CLOSE)
		? text.slice(0, -STYLE_CLOSE.length).replaceAll(STYLE_CLOSE, open) + STYLE_CLOSE
		: text.replaceAll(STYLE_CLOSE, open);
	return open + re_opened + STYLE_CLOSE;
};

/**
 * The module-level styling function, leaving text unstyled until
 * `configure_print_colors` sets one.
 */
export let st: StyleText = (_, v) => v;

/**
 * Configures the module-level styling function for colored output.
 * @param s - the styler, as `style_text_ansi`, or `null` or `undefined` for plain text
 * @returns the styler `st` now is
 */
export const configure_print_colors = (s: StyleText | null | undefined): StyleText => {
	st = s ?? ((_, v) => v);
	return st;
};

/**
 * Formats a key-value pair for printing.
 */
export const print_key_value = (key: string, value: string | number): string =>
	st('gray', `${key}(`) + value + st('gray', ')');

/**
 * Formats a `number` of milliseconds for printing.
 */
export const print_ms = (ms: number, decimals?: number, separator?: string): string => {
	const decimal_count = decimals ?? (ms >= 10 ? 0 : ms < 0.1 ? 2 : 1);
	const rounded = ms.toFixed(decimal_count);
	return st('white', print_number_with_separators(rounded, separator)) + st('gray', 'ms');
};

/**
 * Formats a `number` with separators for improved readability.
 */
export const print_number_with_separators = (v: string, separator = ','): string => {
	if (!separator) return v;
	const decimal_index = v.indexOf('.');
	const start_index = (decimal_index === -1 ? v.length : decimal_index) - 1;
	let s = decimal_index === -1 ? '' : v.slice(start_index + 1);
	let count = 0;
	for (let i = start_index; i >= 0; i--) {
		count++;
		if (count > 3 && count % 3 === 1) s = separator + s;
		s = v[i] + s;
	}
	return s;
};

/**
 * Formats a `string` for printing.
 */
export const print_string = (value: string): string => st('green', `'${value}'`);

/**
 * Formats a `number` for printing.
 */
export const print_number = (value: number): string => st('cyan', value + '');

/**
 * Formats a `boolean` for printing.
 */
export const print_boolean = (value: boolean): string => st('yellow', value + '');

/**
 * Formats any value for printing.
 */
export const print_value = (value: unknown): string => {
	if (Array.isArray(value)) {
		return st('blue', '[') + value.map(print_value).join(st('blue', ', ')) + st('blue', ']');
	}
	switch (typeof value) {
		case 'string':
			return print_string(value);
		case 'number':
			return print_number(value);
		case 'boolean':
			return print_boolean(value);
		case 'object':
			return value === null ? st('blue', 'null') : st('magenta', JSON.stringify(value));
		default:
			return st('blue', value + '');
	}
};

/**
 * Formats an error for printing.
 * Because throwing errors and rejecting promises isn't typesafe,
 * don't assume the arg is an `Error` and try to return something useful.
 */
export const print_error = (err: Error): string =>
	st(
		'yellow',
		err.stack ?? ((err.message && `Error: ${err.message}`) || `Unknown error: ${err as any}`)
	);

/**
 * Formats a timing entry with `key` for printing.
 */
export const print_timing = (key: string | number, timing: number | undefined): string =>
	`${timing === undefined ? '...' : print_ms(timing, undefined)} ${st('gray', '←')} ${st(
		'gray',
		key + ''
	)}`;

/**
 * Prints all timings in a `Timings` object.
 */
export const print_timings = (timings: Timings, log: Logger): void => {
	for (const [key, timing] of timings.entries()) {
		log.debug(print_timing(key, timing));
	}
};
