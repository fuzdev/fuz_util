import type { Timings } from './timings.ts';
import type { Logger } from './log.ts';

/** The styles a `StyleText` such as `st` takes, a subset of Node's `util.styleText` formats. */
export type StyleName =
	'blue' | 'bold' | 'cyan' | 'dim' | 'gray' | 'green' | 'magenta' | 'red' | 'white' | 'yellow';

/** Styles text for a terminal. `style_text_ansi` and Node's `util.styleText` are two. */
export type StyleText = (format: StyleName, text: string) => string;

/** The default foreground, closing every color. */
const COLOR_CLOSE = '\u001b[39m';
/** Normal intensity, closing both `bold` and `dim`. */
const INTENSITY_CLOSE = '\u001b[22m';

interface Style {
	open: string;
	close: string;
	/**
	 * What replaces this style's close code inside the text, as in Node. For a color it's the open
	 * alone. For an intensity it's the close, then the open, because that close ends both `bold`
	 * and `dim`.
	 */
	re_open: string;
}

const create_color = (open: string): Style => ({ open, close: COLOR_CLOSE, re_open: open });
const create_intensity = (open: string): Style => ({
	open,
	close: INTENSITY_CLOSE,
	re_open: INTENSITY_CLOSE + open
});

/** The SGR codes of each style, those of Node's `inspect.colors`. */
const STYLES: Record<StyleName, Style> = {
	blue: create_color('\u001b[34m'),
	bold: create_intensity('\u001b[1m'),
	cyan: create_color('\u001b[36m'),
	dim: create_intensity('\u001b[2m'),
	gray: create_color('\u001b[90m'),
	green: create_color('\u001b[32m'),
	magenta: create_color('\u001b[35m'),
	red: create_color('\u001b[31m'),
	white: create_color('\u001b[37m'),
	yellow: create_color('\u001b[33m')
};

/**
 * Styles text with ANSI SGR codes whatever the output stream is, writing the bytes Node's
 * `util.styleText` writes with `validateStream: false`. Text after a nested style gets `format`
 * again.
 *
 * To color the `print_*` functions, pass it to `configure_print_colors`, after a check such as
 * `log_colors_detect`.
 *
 * @throws Error if `format` isn't a `StyleName`
 */
export const style_text_ansi: StyleText = (format, text) => {
	if (!Object.hasOwn(STYLES, format)) throw new Error(`Unknown style: '${format}'`);
	const { open, close, re_open } = STYLES[format];
	// each close but a final one re-opens this style, as Node's does
	const re_opened = text.endsWith(close)
		? text.slice(0, -close.length).replaceAll(close, re_open) + close
		: text.replaceAll(close, re_open);
	return open + re_opened + close;
};

/**
 * The module-level styling function, leaving text unstyled until
 * `configure_print_colors` sets one.
 */
export let st: StyleText = (_, v) => v;

/**
 * Sets `st`, which the `print_*` functions style with.
 *
 * @param s - the styler, such as `style_text_ansi`, or `null` or `undefined` for plain text
 * @returns the new `st`
 */
export const configure_print_colors = (s: StyleText | null | undefined): StyleText => {
	st = s ?? ((_, v) => v);
	return st;
};

/** Formats a key-value pair as `key(value)`. */
export const print_key_value = (key: string, value: string | number): string =>
	st('gray', `${key}(`) + value + st('gray', ')');

/**
 * Formats a duration in milliseconds, like `12,346ms`.
 *
 * @param decimals - defaults to 0 for 10 and above, 2 for less than 0.1, and 1 between, whatever
 * the sign
 */
export const print_ms = (ms: number, decimals?: number, separator?: string): string => {
	const magnitude = Math.abs(ms);
	const decimal_count = decimals ?? (magnitude >= 10 ? 0 : magnitude < 0.1 ? 2 : 1);
	const rounded = ms.toFixed(decimal_count);
	return st('white', print_number_with_separators(rounded, separator)) + st('gray', 'ms');
};

/** Adds thousands separators to a number that's already text, so `1234.5` becomes `1,234.5`. */
export const print_number_with_separators = (v: string, separator = ','): string => {
	if (!separator) return v;
	if (v.startsWith('-')) return '-' + print_number_with_separators(v.slice(1), separator);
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

/** Formats a string in single quotes, escaping nothing in it. */
export const print_string = (value: string): string => st('green', `'${value}'`);

/** Formats a number without thousands separators. */
export const print_number = (value: number): string => st('cyan', value + '');

export const print_boolean = (value: boolean): string => st('yellow', value + '');

/**
 * Formats a value by its type: an array item by item, and any other object as JSON. An object
 * that `JSON.stringify` refuses, such as a circular one or one holding a bigint, prints like
 * `[object Object]`. An array that contains itself overflows the stack.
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
			return value === null ? st('blue', 'null') : st('magenta', print_object(value));
		default:
			return st('blue', String(value));
	}
};

const print_object = (value: object): string => {
	let json: string | undefined;
	try {
		json = JSON.stringify(value);
	} catch {
		// refused, as it's circular or holds a bigint
	}
	return json ?? Object.prototype.toString.call(value);
};

/**
 * Formats an error as its stack, or as its message when it has no stack. Since anything can be
 * thrown, it accepts values that aren't errors, such as a string or `null`.
 */
export const print_error = (err: Error): string => {
	const { stack, message } = (err as Error | null | undefined) ?? ({} as Partial<Error>);
	return st(
		'yellow',
		typeof stack === 'string'
			? stack
			: message
				? `Error: ${to_text(message)}`
				: `Unknown error: ${to_text(err)}`
	);
};

/** `String(value)`, or like `[object Object]` when that throws, as for `Object.create(null)`. */
const to_text = (value: unknown): string => {
	try {
		return String(value);
	} catch {
		return Object.prototype.toString.call(value);
	}
};

/** Formats a timing in milliseconds as `12ms ← key`, or `... ← key` when it's `undefined`. */
export const print_timing = (key: string | number, timing: number | undefined): string =>
	`${timing === undefined ? '...' : print_ms(timing, undefined)} ${st('gray', '←')} ${st(
		'gray',
		key + ''
	)}`;

/** Logs each timing at the `debug` level. */
export const print_timings = (timings: Timings, log: Logger): void => {
	for (const [key, timing] of timings.entries()) {
		log.debug(print_timing(key, timing));
	}
};
