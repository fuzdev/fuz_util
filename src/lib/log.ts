import { DEV } from 'esm-env';

import { style_text_ansi, type StyleText } from './print.ts';

/**
 * Log level hierarchy from least to most verbose.
 * - `'off'`: No logging
 * - `'error'`: Only errors
 * - `'warn'`: Errors and warnings
 * - `'info'`: Errors, warnings, and info (default)
 * - `'debug'`: All messages including debug
 */
export type LogLevel = 'off' | 'error' | 'warn' | 'info' | 'debug';

/**
 * Console interface subset used by `Logger` for output.
 * Allows custom console implementations for testing.
 */
export type LogConsole = Pick<typeof console, 'error' | 'warn' | 'log'>;

const CHAR_ERROR = '🞩';
const CHAR_WARN = '⚑';
// Info logs have no character prefix - they only show the label.
// This is by design: info is the "default" log level for standard output,
// so it gets minimal visual noise. Error, warn, and debug have distinctive
// prefixes to make them stand out from normal info logs.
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

/**
 * Converts a log level to its numeric value for comparison.
 * Higher numbers indicate more verbose logging.
 * @returns numeric value (0-4)
 */
export const log_level_to_number = (level: LogLevel): number => LOG_LEVEL_VALUES[level];

// throws unless `level` is a `LogLevel`, checked as an own key so a prototype key like
// `'toString'` is refused
function assert_log_level(level: string): asserts level is LogLevel {
	if (!Object.hasOwn(LOG_LEVEL_VALUES, level)) throw new Error(`Invalid log level: '${level}'`);
}

/**
 * Parses and validates a log level string.
 * @returns the validated log level, or `undefined` if `value` is `undefined` or empty
 * @throws Error if `value` is non-empty and not a `LogLevel`, a prototype key like `'toString'`
 *   included
 */
export const log_level_parse = (value: string | undefined): LogLevel | undefined => {
	if (!value) return undefined;
	assert_log_level(value);
	return value;
};

// the level of a logger whose parent chain sets none, before a root calls `configure_log_level`
const DEFAULT_LOG_LEVEL: LogLevel = DEV ? 'debug' : 'info';

let configured_level: LogLevel | null = null;

/**
 * Sets the process-wide default level, for loggers whose parent chain sets no `level`. Without
 * it the default is `'debug'` in dev and `'info'` otherwise, by `esm-env`'s `DEV`, since `log.ts`
 * reads no environment: a root that reads `PUBLIC_LOG_LEVEL` passes it here, as
 * `configure_log_from_env` does, and a Vitest setup file passes `'off'` to keep test output quiet.
 *
 * Every logger follows the call, those made before it included, since `level` is resolved on
 * each log call.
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

// the unstyled form of `style_text_ansi`
const NO_COLOR_ST: StyleText = (_, text) => text;

// the `FORCE_COLOR` values that turn color on, as in Node's `node:tty`; any other value turns it off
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
 * Decides whether output is colored from the environment and which output streams are
 * terminals, for a root to pass to `configure_log_colors` and, as `style_text_ansi` or `null`,
 * to `configure_print_colors`. `configure_log_from_env` decides colors by it.
 *
 * In order:
 * - `FORCE_COLOR` set, even empty: on for `''`, `'1'`, `'2'`, `'3'`, or `'true'`, as in Node,
 *   otherwise off
 * - `NO_COLOR`, `NODE_DISABLE_COLORS`, or `CLAUDECODE` set and non-empty, or `TERM` of
 *   `'dumb'`: off. `CLAUDECODE` marks a Claude Code session, whose output may not render
 *   ANSI codes.
 * - otherwise on only when both stdout and stderr are terminals, so output is never colored on
 *   one stream and plain on the other
 *
 * @param env - the variables of `LOG_COLORS_ENV_NAMES`, as `process.env` or an env handle's
 *   `get_all()`
 * @param terminals - whether stdout and stderr are terminals, read only when no variable decides,
 *   `stdout` first and `stderr` only when `stdout` is one
 * @returns whether to color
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
 * Sets the process-wide colors default, for loggers whose parent chain sets no `colors`, a custom
 * `console` included. Without it output is plain, since `log.ts` reads no environment and no
 * stream: a root decides once, as with `log_colors_detect` or `configure_log_from_env`, and passes
 * its decision here, and `style_text_ansi` or `null` to `configure_print_colors`.
 *
 * Every logger follows the call, those made before it included, since `colors` is resolved on
 * each log call.
 *
 * @param colors - whether to color, or `null` or `undefined` to return to plain output
 */
export const configure_log_colors = (colors: boolean | null | undefined): void => {
	configured_colors = colors ?? null;
};

/**
 * The environment `configure_log_from_env` reads: `LogColorsEnv` and `PUBLIC_LOG_LEVEL`.
 */
export const LOG_ENV_NAMES = [...LOG_COLORS_ENV_NAMES, 'PUBLIC_LOG_LEVEL'] as const;

/**
 * The environment `configure_log_from_env` reads, a variable `undefined` when unset.
 */
export type LogEnv = Readonly<Partial<Record<(typeof LOG_ENV_NAMES)[number], string | undefined>>>;

/**
 * Sets the process-wide `Logger` defaults from the environment, the `Logger`'s whole setup in one
 * call: the level from `PUBLIC_LOG_LEVEL`, unset or empty returning to `DEV`'s, and colors by
 * `log_colors_detect`. It sets nothing when it throws. `print.ts`'s `st` is configured apart, with
 * `configure_print_colors`.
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
 * @param env - the variables of `LOG_ENV_NAMES`, as `process.env` or an env handle's `get_all()`
 * @param terminals - whether stdout and stderr are terminals, as for `log_colors_detect`
 * @throws Error if `PUBLIC_LOG_LEVEL` is set, non-empty, and isn't a `LogLevel`
 */
export const configure_log_from_env = (env: LogEnv, terminals: LogTerminals): void => {
	const level = log_level_parse(env.PUBLIC_LOG_LEVEL);
	const colors = log_colors_detect(env, terminals);
	configure_log_level(level);
	configure_log_colors(colors);
};

/**
 * Simple, flexible logger with support for child loggers and automatic context.
 *
 * Features:
 * - Instance-based configuration, over process-wide defaults a root sets once with
 *   `configure_log_from_env`, or `configure_log_level` and `configure_log_colors`
 * - Child loggers with automatic label concatenation
 * - Parent chain inheritance for level, console, and colors
 * - Reads no environment and no stream: unconfigured, output is plain, at `'debug'` in dev and
 *   `'info'` otherwise
 *
 * @example
 * ```ts
 * // Basic logger
 * const log = new Logger('app');
 * log.info('starting'); // [app] ➤ starting
 *
 * // Child logger
 * const db_log = log.child('db');
 * db_log.info('connected'); // [app:db] ➤ connected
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
	 * Creates a new Logger instance.
	 *
	 * @param label - optional label for this logger. Can be `undefined` for no label, or an
	 *   empty string `''` which is functionally equivalent (both produce no brackets in output).
	 *   Note: Empty strings are only allowed for root loggers - child loggers cannot have empty labels.
	 * @param options - optional configuration for level, colors, and console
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
	 * Dynamic getter for level - checks override, then parent, then the process-wide default:
	 * `configure_log_level`'s, else `'debug'` in dev and `'info'` otherwise.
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

	/**
	 * Setter for level - creates override.
	 */
	set level(value: LogLevel) {
		assert_log_level(value); // throws if not a `LogLevel`, `''` included
		this.#level_override = value;
	}

	/**
	 * Dynamic getter for colors - checks override, then parent, then the process-wide default:
	 * `configure_log_colors`'s, else off. Output is styled exactly when this is `true`, so an
	 * override or a configured value forces colors on or off whatever the output stream is.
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

	/**
	 * Setter for colors - creates override.
	 */
	set colors(value: boolean) {
		this.#colors_override = value;
	}

	/**
	 * Dynamic getter for console - checks override, then parent, then global console.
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

	/**
	 * Setter for console - creates override.
	 */
	set console(value: LogConsole) {
		this.#console_override = value;
	}

	/**
	 * Gets the root logger by walking up the parent chain.
	 * Useful for setting global configuration that affects all child loggers.
	 * @returns the root logger (the one without a parent)
	 */
	get root(): Logger {
		let current: Logger = this; // eslint-disable-line consistent-this, @typescript-eslint/no-this-alias
		while (current.parent) {
			current = current.parent;
		}
		return current;
	}

	/**
	 * Clears the level override for this logger, restoring inheritance from parent.
	 * After calling this, the logger will dynamically inherit the level from its parent
	 * (or use the default level if it has no parent).
	 * @mutates this - clears `#level_override` and the cached `#cached_level_string` / `#cached_level` so subsequent calls walk the parent chain
	 */
	clear_level_override(): void {
		this.#level_override = undefined;
		this.#cached_level_string = undefined;
		this.#cached_level = undefined;
	}

	/**
	 * Clears the colors override for this logger, restoring inheritance from parent.
	 * After calling this, the logger will dynamically inherit colors from its parent
	 * (or use the default colors behavior if it has no parent).
	 * @mutates this - clears `#colors_override` and invalidates the cached prefix strings (`#cached_colors`, `#cached_error`, `#cached_warn`, `#cached_info`, `#cached_debug`) so prefixes recompute on next log call
	 */
	clear_colors_override(): void {
		this.#colors_override = undefined;
		// Invalidate prefix caches since colors affect them
		this.#cached_colors = undefined;
		this.#cached_error = undefined;
		this.#cached_warn = undefined;
		this.#cached_info = undefined;
		this.#cached_debug = undefined;
	}

	/**
	 * Clears the console override for this logger, restoring inheritance from parent.
	 * After calling this, the logger will dynamically inherit the console from its parent
	 * (or use the global console if it has no parent).
	 */
	clear_console_override(): void {
		this.#console_override = undefined;
	}

	/**
	 * Ensures prefix cache is valid by checking if colors configuration changed.
	 * Uses pull-based invalidation: checks colors on each access and invalidates cached
	 * prefixes if colors changed. This automatically handles inheritance changes since
	 * `this.colors` getter walks the parent chain on each access.
	 *
	 * Invalidates all 4 cached prefix strings when colors change, since they all depend
	 * on the color configuration.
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

	/**
	 * Formats the label portion of log output with the given style function.
	 * Applies color styling if enabled, otherwise returns plain bracketed label.
	 */
	#format_label(st: StyleText, colored: boolean): string {
		if (!this.label) return '';

		return colored
			? `${st('gray', '[')}${st('magenta', this.label)}${st('gray', ']')}`
			: `[${this.label}]`;
	}

	/**
	 * Gets the formatted error prefix, lazily computing and caching if needed.
	 * Lazy computation means prefixes are only built when the corresponding log method
	 * is first called, avoiding work for unused log levels.
	 */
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

	/**
	 * Gets the formatted warn prefix, lazily computing and caching if needed.
	 */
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

	/**
	 * Gets the formatted info prefix, lazily computing and caching if needed.
	 * Note: info has no colored prefix character, only the label.
	 */
	#get_info_prefix(): string {
		this.#ensure_cache_valid();
		if (this.#cached_info === undefined) {
			const st = this.#cached_st!;
			const label = this.#format_label(st, this.#cached_colors!);
			this.#cached_info = label || '';
		}
		return this.#cached_info;
	}

	/**
	 * Gets the formatted debug prefix, lazily computing and caching if needed.
	 */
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

	/**
	 * Gets the cached numeric level value, updating cache if level changed.
	 * Called on every log method invocation to check if the message should be filtered.
	 * Caches the numeric value (from LOG_LEVEL_VALUES dictionary) to avoid repeated lookups.
	 * Uses pull-based invalidation: checks `this.level` getter which handles inheritance.
	 */
	#get_cached_level(): number {
		const current_level_string = this.level;
		if (this.#cached_level_string !== current_level_string) {
			this.#cached_level_string = current_level_string;
			this.#cached_level = LOG_LEVEL_VALUES[current_level_string];
		}
		return this.#cached_level!;
	}

	/**
	 * Creates a child logger with automatic label concatenation.
	 * Children inherit parent configuration unless overridden.
	 *
	 * @param label - child label (will be concatenated with parent label using `:`)
	 *   Cannot be an empty string - empty labels would result in confusing output like `parent:`
	 *   with a trailing colon. Use `undefined` or `''` only for root loggers.
	 * @param options - optional configuration overrides
	 * @returns new `Logger` instance with concatenated label
	 * @throws Error if label is an empty string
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

	/**
	 * Logs an error message with `🞩error🞩` prefix.
	 * Only outputs if current level is `error` or higher.
	 */
	error(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.error) return;
		this.console.error(this.#get_error_prefix(), ...args);
	}

	/**
	 * Logs a warning message with `⚑warn⚑` prefix.
	 * Only outputs if current level is `warn` or higher.
	 */
	warn(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.warn) return;
		this.console.warn(this.#get_warn_prefix(), ...args);
	}

	/**
	 * Logs an informational message.
	 * Unlike error/warn/debug, info has no character prefix - only the label is shown.
	 * This keeps standard output clean since info is the default log level.
	 * Only outputs if current level is `info` or higher.
	 */
	info(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.info) return;
		const prefix = this.#get_info_prefix();
		if (prefix) {
			this.console.log(prefix, ...args);
		} else {
			this.console.log(...args);
		}
	}

	/**
	 * Logs a debug message with `┆debug┆` prefix.
	 * Only outputs if current level is `debug`.
	 */
	debug(...args: Array<unknown>): void {
		if (this.#get_cached_level() < LOG_LEVEL_VALUES.debug) return;
		this.console.log(this.#get_debug_prefix(), ...args);
	}

	/**
	 * Logs raw output without any prefix, formatting, or level filtering.
	 * Bypasses the logger's level checking, prefix formatting, and color application entirely.
	 *
	 * Note: This method ignores the configured log level - it always outputs regardless of
	 * whether the logger is set to `'off'` or any other level.
	 */
	raw(...args: Array<unknown>): void {
		this.console.log(...args);
	}
}

export interface LoggerOptions {
	/**
	 * Log level for this logger instance.
	 * Inherits from parent or defaults to the process-wide default (see the `Logger` `level` getter).
	 */
	level?: LogLevel;

	/**
	 * Console interface for output.
	 * Inherits from parent or defaults to global console.
	 * Useful for testing.
	 */
	console?: LogConsole;

	/**
	 * Whether to use colors in output, forcing them on or off whatever the output stream is.
	 * Inherits from parent or defaults to `configure_log_colors`'s value, else off.
	 */
	colors?: boolean;
}

// Internal type for child() implementation
interface InternalLoggerOptions extends LoggerOptions {
	parent?: Logger;
}
