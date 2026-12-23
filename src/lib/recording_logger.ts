import {
	log_level_to_number,
	Logger,
	type LogConsole,
	type LoggerOptions,
	type LogLevel
} from './log.ts';
import { noop } from './function.ts';

/** The methods of `Logger` that log. */
export type LogMethod = 'error' | 'warn' | 'info' | 'debug' | 'raw';

/** One call that a `RecordingLogger` recorded. */
export interface LogRecord {
	method: LogMethod;
	/** The label of the logger called, which for a child joins its parent's. */
	label: string | undefined;
	args: Array<unknown>;
}

const SILENT_CONSOLE: LogConsole = { error: noop, warn: noop, log: noop };

/** `String` throws on an object that has no prototype. */
const to_text = (value: unknown): string => {
	try {
		return String(value);
	} catch {
		return Object.prototype.toString.call(value);
	}
};

/** Adds the `parent` that only `RecordingLogger.child` passes. */
interface ChildOptions extends LoggerOptions {
	parent?: RecordingLogger;
}

/**
 * A `Logger` that keeps what's logged, for a test to read, and writes it nowhere unless given a
 * `console`. Its `child` loggers record to the same `records`.
 *
 * It records what its `level` lets through, `'debug'` unless `options` sets another, whatever
 * `configure_log_level` set.
 *
 * @example
 * ```ts
 * const log = new RecordingLogger();
 * await sync_repos({ log });
 * assert.deepStrictEqual(log.texts('error'), []);
 * assert.deepStrictEqual(log.texts('info'), ['synced 2 repos']);
 * ```
 */
export class RecordingLogger extends Logger {
	/** Every recorded call in order. To forget them, set its `length` to 0. */
	readonly records: Array<LogRecord>;

	constructor(label?: string, options: LoggerOptions = {}) {
		const { parent } = options as ChildOptions;
		// a child inherits both
		super(label, {
			...options,
			level: options.level ?? (parent ? undefined : 'debug'),
			console: options.console ?? (parent ? undefined : SILENT_CONSOLE)
		});
		this.records = parent?.records ?? [];
	}

	/**
	 * The text of each recorded call, its arguments joined with spaces, without the label or the
	 * level's prefix. A plain object is `[object Object]`: read its `args` in `records` instead.
	 *
	 * @param method - only the calls of this one
	 */
	texts(method?: LogMethod): Array<string> {
		return this.records
			.filter((r) => method === undefined || r.method === method)
			.map((r) => r.args.map(to_text).join(' '));
	}

	override child(label: string, options?: LoggerOptions): RecordingLogger {
		const child_options: ChildOptions = { ...options, parent: this };
		return new RecordingLogger(super.child(label).label, child_options);
	}

	#record(method: LogMethod, level: LogLevel, args: Array<unknown>): void {
		if (log_level_to_number(this.level) < log_level_to_number(level)) return;
		this.records.push({ method, label: this.label, args });
	}

	override error(...args: Array<unknown>): void {
		this.#record('error', 'error', args);
		super.error(...args);
	}

	override warn(...args: Array<unknown>): void {
		this.#record('warn', 'warn', args);
		super.warn(...args);
	}

	override info(...args: Array<unknown>): void {
		this.#record('info', 'info', args);
		super.info(...args);
	}

	override debug(...args: Array<unknown>): void {
		this.#record('debug', 'debug', args);
		super.debug(...args);
	}

	override raw(...args: Array<unknown>): void {
		this.#record('raw', 'off', args);
		super.raw(...args);
	}
}
