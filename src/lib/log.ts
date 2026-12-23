import { DEV } from 'esm-env';

import { style_text_ansi, type StyleText } from './print.ts';

/**
 * Log levels from least to most verbose. Each outputs its own messages and those of the levels
 * before it, and `'off'` silences all but `Logger.raw`.
 */
export type LogLevel = 'off' | 'error' | 'warn' | 'info' | 'debug';

/**
 * The console methods `Logger` writes to: `error` and `warn` for the methods of those names, and
 * `log` for `info`, `debug`, and `raw`.
 */
export type LogConsole = Pick<typeof console, 'error' | 'warn' | 'log'>;

const CHAR_ERROR = '🞩';
const CHAR_WARN = '⚑';
// Info has no character prefix, only the label, so ordinary output stays quiet
// and error, warn, and debug stand out.
const CHAR_DEBUG = '┆';

// Pre-computed method prefix strings
const PREFIX_ERROR = `${CHAR_ERROR}error${CHAR_ERROR}`;
const PREFIX_WARN = `${CHAR_WARN}warn${CHAR_WARN}`;
// Info has no prefix - see CHAR_DEBUG comment above
const PREFIX_DEBUG = `${CHAR_DEBUG}debug${CHAR_DEBUG}`;

const LOG_LEVEL_VALUES: Record<LogLevel, number> = {
	off: 0,
	error: 1,
	warn: 2,
	info: 3,
	debug: 4
};

/** The level's verbosity as a number, from 0 for `'off'` to 4 for `'debug'`. */
export const log_level_to_number = (level: LogLevel): number => LOG_LEVEL_VALUES[level];

/**
 * Throws unless `level` is a `LogLevel`. It checks for an own key, so a prototype key like
 * `'toString'` is refused.
 */
function assert_log_level(level: string): asserts level is LogLevel {
	if (!Object.hasOwn(LOG_LEVEL_VALUES, level)) throw new Error(`Invalid log level: '${level}'`);
}

/**
 * Validates a log level read as text.
 * @returns `undefined` if `value` is `undefined` or empty
 * @throws Error if `value` is non-empty and not a `LogLevel`
 */
export const log_level_parse = (value: string | undefined): LogLevel | undefined => {
	if (!value) return undefined;
	assert_log_level(value);
	return value;
};

/** The default level while `configure_log_level` has set none. */
const DEFAULT_LOG_LEVEL: LogLevel = DEV ? 'debug' : 'info';

let configured_level: LogLevel | null = null;

/**
 * Sets the process-wide default level, for loggers whose parent chain sets no `level`. Loggers
 * made before the call follow it too.
 *
 * Without it the default is `'debug'` when `esm-env`'s `DEV` is true and `'info'` otherwise, as in
 * plain Node with no `NODE_ENV`. A root that reads `PUBLIC_LOG_LEVEL` calls
 * `configure_log_from_env`, and a Vitest setup file can pass `'off'` to keep test output quiet.
 *
 * The setting is held by the loaded copy of `log.ts`, so a second installed copy of the package
 * needs its own call.
 *
 * @param level - the default level, or `null` or `undefined` to return to `DEV`'s
 * @throws Error if `level` isn't a `LogLevel`
 */
export const configure_log_level = (level: LogLevel | null | undefined): void => {
	if (level == null) {
		configured_level = null;
		return;
	}
	assert_log_level(level);
	configured_level = level;
};

/** The unstyled counterpart of `style_text_ansi`. */
const NO_COLOR_ST: StyleText = (_, text) => text;

/** The `FORCE_COLOR` values that turn color on, as in Node's `node:tty`. Any other turns it off. */
const FORCE_COLOR_ON = new Set(['', '1', '2', '3', 'true']);

/**
 * The environment variables `log_colors_detect` reads, in the order it reads them. A root that
 * holds a narrowable env handle can pass `env.narrow(LOG_COLORS_ENV_NAMES).get_all()`.
 */
export const LOG_COLORS_ENV_NAMES = [
	'FORCE_COLOR',
	'NO_COLOR',
	'NODE_DISABLE_COLORS',
	'CLAUDECODE',
	'TERM'
] as const;

/**
 * The environment `log_colors_detect` reads, a variable `undefined` when unset. `process.env` and
 * a plain record of every variable pass as they are.
 */
export type LogColorsEnv = Readonly<
	Partial<Record<(typeof LOG_COLORS_ENV_NAMES)[number], string | undefined>>
>;

/**
 * Whether stdout and stderr are terminals, `undefined` counting as no terminal, as Node's `isTTY`
 * is off one. `log_colors_detect` reads them only when no variable decides, `stdout` first, so a
 * root can pass getters that create a stream only when asked.
 */
export interface LogTerminals {
	readonly stdout: boolean | undefined;
	readonly stderr: boolean | undefined;
}

/**
 * Decides whether to color output, from environment variables and whether the output streams are
 * terminals. A root passes the result to `configure_log_colors`, or calls `configure_log_from_env`
 * to decide and set in one step. `print.ts`'s `st` is configured separately: when coloring, pass
 * `style_text_ansi` to `configure_print_colors`.
 *
 * The first of these that applies decides:
 * - `FORCE_COLOR` set, even empty: on for `''`, `'1'`, `'2'`, `'3'`, or `'true'`, as in Node,
 *   otherwise off
 * - `NO_COLOR`, `NODE_DISABLE_COLORS`, or `CLAUDECODE` (a Claude Code session) set and non-empty,
 *   or `TERM` of `'dumb'`: off
 * - otherwise on only when both stdout and stderr are terminals, so output is never colored on
 *   one stream and plain on the other
 */
export const log_colors_detect = (env: LogColorsEnv, terminals: LogTerminals): boolean => {
	const force_color = env.FORCE_COLOR;
	if (force_color !== undefined) return FORCE_COLOR_ON.has(force_color);
	if (env.NO_COLOR || env.NODE_DISABLE_COLORS || env.CLAUDECODE || env.TERM === 'dumb') {
		return false;
	}
	return terminals.stdout === true && terminals.stderr === true;
};

let configured_colors: boolean | null = null;

/**
 * Sets the process-wide default for `colors`, for loggers whose parent chain sets none, those with
 * a custom `console` included. Loggers made before the call follow it too. Without it colors are
 * off. `log_colors_detect` can make the decision, from the environment and the output streams.
 *
 * As with `configure_log_level`, each loaded copy of `log.ts` holds its own setting.
 *
 * @param colors - whether to color, or `null` or `undefined` to return to off
 */
export const configure_log_colors = (colors: boolean | null | undefined): void => {
	configured_colors = colors ?? null;
};

/** The names of the environment variables `configure_log_from_env` reads. */
export const LOG_ENV_NAMES = [...LOG_COLORS_ENV_NAMES, 'PUBLIC_LOG_LEVEL'] as const;

/** The environment `configure_log_from_env` reads, a variable `undefined` when unset. */
export type LogEnv = Readonly<Partial<Record<(typeof LOG_ENV_NAMES)[number], string | undefined>>>;

/**
 * Sets the process-wide `Logger` defaults from the environment: the level from `PUBLIC_LOG_LEVEL`,
 * and colors by `log_colors_detect`. An unset or empty `PUBLIC_LOG_LEVEL` returns the level to
 * `DEV`'s (`configure_log_level`). It sets nothing when it throws.
 *
 * It leaves `print.ts`'s `st` alone, which `configure_print_colors` sets.
 *
 * @example
 * ```ts
 * // a Node root, its streams read only when no variable decides colors
 * configure_log_from_env(process.env, {
 * 	get stdout() {
 * 		return process.stdout.isTTY;
 * 	},
 * 	get stderr() {
 * 		return process.stderr.isTTY;
 * 	}
 * });
 * ```
 *
 * @throws Error if `PUBLIC_LOG_LEVEL` is set, non-empty, and isn't a `LogLevel`
 */
export const configure_log_from_env = (env: LogEnv, terminals: LogTerminals): void => {
	const level = log_level_parse(env.PUBLIC_LOG_LEVEL);
	const colors = log_colors_detect(env, terminals);
	configure_log_level(level);
	configure_log_colors(colors);
};

/**
 * Escapes the `%`s of a prefix, which a console reads as a format string when arguments follow it.
 * With none it prints the prefix as is, so nothing is escaped.
 */
const escape_prefix = (prefix: string, args: Array<unknown>): string =>
	args.length === 0 ? prefix : prefix.replaceAll('%', '%%');

/**
 * A leveled logger over `console`, with labeled child loggers.
 *
 * `level`, `colors`, and `console` each resolve on every log call: the logger's own, else its
 * nearest ancestor's, else the default. So a change to a parent, or to a default through
 * `configure_log_from_env`, reaches the loggers that already exist.
 *
 * @example
 * ```ts
 * // Basic logger
 * const log = new Logger('app');
 * log.info('starting'); // [app] starting
 *
 * // Child logger
 * const db_log = log.child('db');
 * db_log.info('connected'); // [app:db] connected
 *
 * // Custom configuration
 * const verbose_log = new Logger('debug', { level: 'debug', colors: true });
 * ```
 */
export class Logger {
	readonly label?: string;
	readonly parent?: Logger;

	// Private override fields (undefined = inherit from parent)
	#level_override?: LogLevel;
	#colors_override?: boolean;
	#console_override?: LogConsole;

	// Lazy cache for formatted prefixes (individually cached and invalidated when colors change)
	#cached_colors?: boolean;
	#cached_st?: StyleText;
	#cached_error?: string;
	#cached_warn?: string;
	#cached_info?: string;
	#cached_debug?: string;

	#cached_level_string?: LogLevel;
	#cached_level?: number;

	/**
	 * @param label - shown in brackets before each message, with no brackets for `undefined` or `''`
	 */
	constructor(label?: string, options: LoggerOptions = {}) {
		this.label = label;
		this.parent = (options as InternalLoggerOptions).parent;

		// Set overrides if provided (undefined = inherit from parent)
		if (options.level !== undefined) {
			assert_log_level(options.level); // throws if not a `LogLevel`, `''` included
			this.#level_override = options.level;
		}
		if (options.colors !== undefined) {
			this.#colors_override = options.colors;
		}
		if (options.console !== undefined) {
			this.#console_override = options.console;
		}
	}

	/**
	 * The logger's own level, else its nearest ancestor's, else the default (`configure_log_level`).
	 * Setting it gives the logger its own, until `clear_level_override`.
	 */
	get level(): LogLevel {
		if (this.#level_override !== undefined) {
			return this.#level_override;
		}
		if (this.parent) {
			return this.parent.level;
		}
		return configured_level ?? DEFAULT_LOG_LEVEL;
	}

	set level(value: LogLevel) {
		assert_log_level(value); // throws if not a `LogLevel`, `''` included
		this.#level_override = value;
	}

	/**
	 * Whether the prefix and label are styled: the logger's own setting, else its nearest ancestor's,
	 * else the default (`configure_log_colors`). `true` writes ANSI codes whatever the output stream
	 * is. Setting it gives the logger its own, until `clear_colors_override`.
	 *
	 * Logged arguments are left to the console. On a terminal, Node's console can style numbers and
	 * objects even when this is `false`.
	 */
	get colors(): boolean {
		if (this.#colors_override !== undefined) {
			return this.#colors_override;
		}
		if (this.parent) {
			return this.parent.colors;
		}
		return configured_colors ?? false;
	}

	set colors(value: boolean) {
		this.#colors_override = value;
	}

	/**
	 * The logger's own console, else its nearest ancestor's, else the global `console`. Setting it
	 * gives the logger its own, until `clear_console_override`.
	 */
	get console(): LogConsole {
		if (this.#console_override !== undefined) {
			return this.#console_override;
		}
		if (this.parent) {
			return this.parent.console;
		}
		return console;
	}

	set console(value: LogConsole) {
		this.#console_override = value;
	}

	/** The topmost ancestor, or this logger itself when it has no parent. */
	get root(): Logger {
		let current: Logger = this; // eslint-disable-line consistent-this, @typescript-eslint/no-this-alias
		while (current.parent) {
			current = current.parent;
		}
		return current;
	}

	/** Removes the logger's own level, so it follows its parent, or the default, again. */
	clear_level_override(): void {
		this.#level_override = undefined;
		this.#cached_level_string = undefined;
		this.#cached_level = undefined;
	}

	/** Removes the logger's own `colors`, so it follows its parent, or the default, again. */
	clear_colors_override(): void {
		this.#colors_override = undefined;
		// Invalidate prefix caches since colors affect them
		this.#cached_colors = undefined;
		this.#cached_error = undefined;
		this.#cached_warn = undefined;
		this.#cached_info = undefined;
		this.#cached_debug = undefined;
	}

	/** Removes the logger's own console, so it follows its parent, or the global one, again. */
	clear_console_override(): void {
		this.#console_override = undefined;
	}

	/**
	 * Drops the cached prefixes when `colors` has changed. Each prefix getter calls it first, since
	 * nothing tells a logger that an ancestor or the default changed.
	 */
	#ensure_cache_valid(): void {
		const current_colors = this.colors;
		if (this.#cached_colors !== current_colors) {
			this.#cached_colors = current_colors;
			this.#cached_st = current_colors ? style_text_ansi : NO_COLOR_ST;
			this.#cached_error = undefined;
			this.#cached_warn = undefined;
			this.#cached_info = undefined;
			this.#cached_debug = undefined;
		}
	}

	/** The label in brackets, or `''` when there is none. */
	#format_label(st: StyleText, colored: boolean): string {
		if (!this.label) return '';

		return colored
			? `${st('gray', '[')}${st('magenta', this.label)}${st('gray', ']')}`
			: `[${this.label}]`;
	}

	#get_error_prefix(): string {
		this.#ensure_cache_valid();
		if (this.#cached_error === undefined) {
			const st = this.#cached_st!;
			const prefix = st('red', PREFIX_ERROR);
			const label = this.#format_label(st, this.#cached_colors!);
			this.#cached_error = label ? `${prefix} ${label}` : prefix;
		}
		return this.#cached_error;
	}

	#get_warn_prefix(): string {
		this.#ensure_cache_valid();
		if (this.#cached_warn === undefined) {
			const st = this.#cached_st!;
			const prefix = st('yellow', PREFIX_WARN);
			const label = this.#format_label(st, this.#cached_colors!);
			this.#cached_warn = label ? `${prefix} ${label}` : prefix;
		}
		return this.#cached_warn;
	}

	/** The label alone, `''` when there is none. */
	#get_info_prefix(): string {
		this.#ensure_cache_valid();
		if (this.#cached_info === undefined) {
			const st = this.#cached_st!;
			const label = this.#format_label(st, this.#cached_colors!);
			this.#cached_info = label || '';
		}
		return this.#cached_info;
	}

	#get_debug_prefix(): string {
		this.#ensure_cache_valid();
		if (this.#cached_debug === undefined) {
			const st = this.#cached_st!;
			const prefix = st('gray', PREFIX_DEBUG);
			const label = this.#format_label(st, this.#cached_colors!);
			this.#cached_debug = label ? `${prefix} ${label}` : prefix;
		}
		return this.#cached_debug;
	}

	#get_cached_level(): number {
		const current_level_string = this.level;
		if (this.#cached_level_string !== current_level_string) {
			this.#cached_level_string = current_level_string;
			this.#cached_level = LOG_LEVEL_VALUES[current_level_string];
		}
		return this.#cached_level!;
	}

	/**
	 * Creates a logger that inherits this one's `level`, `colors`, and `console` where `options` sets
	 * none.
	 *
	 * @param label - joined to this logger's label with `:`, or used alone when it has none
	 * @throws Error if `label` is empty
	 *
	 * @example
	 * ```ts
	 * const app_log = new Logger('app');
	 * const db_log = app_log.child('db'); // label: 'app:db'
	 * const query_log = db_log.child('query'); // label: 'app:db:query'
	 * ```
	 */
	child(label: string, options: LoggerOptions = {}): Logger {
		if (label === '') {
			throw new Error('Logger label cannot be empty when creating child');
		}

		const child_label = this.label ? `${this.label}:${label}` : label;

		// Pass parent reference and all config options
		const internal_options: InternalLoggerOptions = {
			...options,
			parent: this
		};
		return new Logger(child_label, internal_options);
	}

	/** Logs to `console.error` after `🞩error🞩` and the label, at every level but `'off'`. */
	error(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.error) return;
		this.console.error(escape_prefix(this.#get_error_prefix(), args), ...args);
	}

	/** Logs to `console.warn` after `⚑warn⚑` and the label, at `'warn'` and more verbose levels. */
	warn(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.warn) return;
		this.console.warn(escape_prefix(this.#get_warn_prefix(), args), ...args);
	}

	/** Logs to `console.log` after the label alone, at `'info'` and `'debug'`. */
	info(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.info) return;
		const prefix = this.#get_info_prefix();
		if (prefix) {
			this.console.log(escape_prefix(prefix, args), ...args);
		} else {
			this.console.log(...args);
		}
	}

	/** Logs to `console.log` after `┆debug┆` and the label, at `'debug'` only. */
	debug(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.debug) return;
		this.console.log(escape_prefix(this.#get_debug_prefix(), args), ...args);
	}

	/** Logs to `console.log` with no prefix or label, at every level, `'off'` included. */
	raw(...args: Array<unknown>): void {
		this.console.log(...args);
	}
}

export interface LoggerOptions {
	/** The logger's own level. Omitted, its parent's, or the default (`configure_log_level`). */
	level?: LogLevel;

	/** Where the logger writes. Omitted, its parent's, or the global `console`. */
	console?: LogConsole;

	/**
	 * Whether to style the prefix and label with ANSI codes, whatever the output stream is.
	 * Omitted, its parent's, or the default (`configure_log_colors`).
	 */
	colors?: boolean;
}

/** Adds the `parent` that only `Logger.child` passes. */
interface InternalLoggerOptions extends LoggerOptions {
	parent?: Logger;
}
