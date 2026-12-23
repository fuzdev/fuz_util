/**
 * Measures elapsed time in nanoseconds, on Node and in browsers, and formats it.
 *
 * @module
 */

/** A clock for measuring elapsed time. */
export interface Timer {
	/**
	 * The clock's reading in nanoseconds. Where it counts from is up to the timer, so only the
	 * difference between two readings of one timer means anything.
	 */
	now: () => number;
}

/** Reads `process.hrtime.bigint()`, so it needs Node or a runtime with Node's `process`. */
export const timer_node: Timer = {
	now: (): number => {
		const ns = process.hrtime.bigint();
		return Number(ns); // Native nanoseconds
	}
};

/**
 * Reads `performance.now()`, converted to nanoseconds.
 *
 * Browsers coarsen that clock to hinder timing attacks, in steps that can be a millisecond long.
 * Something faster than one step measures as 0 or as a whole step, so benchmark it on Node with
 * `timer_node`, or time many runs of it together.
 */
export const timer_browser: Timer = {
	now: (): number => {
		return performance.now() * 1_000_000; // Convert ms to ns
	}
};

const detect_timer_fn = (): (() => number) => {
	// Check if we're in Node.js with hrtime.bigint support

	if (typeof process !== 'undefined' && process.hrtime) {
		try {
			if (typeof process.hrtime.bigint !== 'undefined') {
				return timer_node.now;
			}
		} catch {
			// Ignore and fall through
		}
	}
	// Fallback to performance.now() (works in browsers and modern Node.js)
	if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
		return timer_browser.now;
	}
	// Last resort: Date.now() (millisecond precision only)
	return () => Date.now() * 1_000_000;
};

let _cached_timer_fn: (() => number) | null = null;
const get_timer_fn = (): (() => number) => {
	if (_cached_timer_fn === null) {
		_cached_timer_fn = detect_timer_fn();
	}
	return _cached_timer_fn;
};

/**
 * The first clock the runtime has, of `timer_node`'s, `timer_browser`'s, and `Date.now()`. It's
 * chosen on the first reading and kept.
 */
export const timer_default: Timer = {
	now: (): number => get_timer_fn()()
};

export const TIME_NS_PER_US = 1_000;
export const TIME_NS_PER_MS = 1_000_000;
export const TIME_NS_PER_SEC = 1_000_000_000;

export const time_ns_to_us = (ns: number): number => ns / TIME_NS_PER_US;

export const time_ns_to_ms = (ns: number): number => ns / TIME_NS_PER_MS;

export const time_ns_to_sec = (ns: number): number => ns / TIME_NS_PER_SEC;

export type TimeUnit = 'ns' | 'us' | 'ms' | 's';

/**
 * The label of each unit, as `time_format` writes it. The one for `us` starts with the Greek
 * letter `μ` (U+03BC), not the micro sign (U+00B5) that looks the same.
 */
export const TIME_UNIT_DISPLAY: Record<TimeUnit, string> = { ns: 'ns', us: 'μs', ms: 'ms', s: 's' };

/**
 * One unit to show a set of nanosecond values in: the largest in which their median is at least
 * 1, or `ns` when it's under a nanosecond. The median of an even count is the upper of the two
 * middle values. Values that are zero, negative, or not finite are ignored, and with none left
 * the unit is `ms`.
 */
export const time_unit_detect_best = (values_ns: Array<number>): TimeUnit => {
	if (values_ns.length === 0) return 'ms';

	// Filter out invalid values
	const valid = values_ns.filter((v) => isFinite(v) && v > 0);
	if (valid.length === 0) return 'ms';

	// Find the median value (more stable than mean for outliers)
	const sorted = [...valid].sort((a, b) => a - b);
	const median = sorted[Math.floor(sorted.length / 2)]!;

	// Choose unit based on median magnitude
	if (median < 1_000) {
		return 'ns'; // < 1μs
	} else if (median < 1_000_000) {
		return 'us'; // < 1ms
	} else if (median < 1_000_000_000) {
		return 'ms'; // < 1s
	} else {
		return 's'; // >= 1s
	}
};

/** Formats nanoseconds in `unit`, like `3.87μs`. `NaN` and the infinities get no unit. */
export const time_format = (ns: number, unit: TimeUnit, decimals: number = 2): string => {
	if (!isFinite(ns)) return String(ns);

	switch (unit) {
		case 'ns':
			return `${ns.toFixed(decimals)}ns`;
		case 'us':
			return `${time_ns_to_us(ns).toFixed(decimals)}μs`;
		case 'ms':
			return `${time_ns_to_ms(ns).toFixed(decimals)}ms`;
		case 's':
			return `${time_ns_to_sec(ns).toFixed(decimals)}s`;
	}
};

/**
 * Formats nanoseconds in the largest unit in which the value is at least 1, and in `ns` below
 * that. The sign doesn't affect the unit.
 *
 * @example
 * ```ts
 * time_format_adaptive(500) // => '500.00ns'
 * time_format_adaptive(1500) // => '1.50μs'
 * time_format_adaptive(1500000) // => '1.50ms'
 * time_format_adaptive(1500000000) // => '1.50s'
 * ```
 */
export const time_format_adaptive = (ns: number, decimals: number = 2): string => {
	if (!isFinite(ns)) return String(ns);

	const magnitude = Math.abs(ns);
	if (magnitude < 1_000) {
		return time_format(ns, 'ns', decimals);
	} else if (magnitude < 1_000_000) {
		return time_format(ns, 'us', decimals);
	} else if (magnitude < 1_000_000_000) {
		return time_format(ns, 'ms', decimals);
	} else {
		return time_format(ns, 's', decimals);
	}
};

/** One timed call, its elapsed time given in three units. */
export interface TimeResult {
	elapsed_ns: number;
	elapsed_us: number;
	elapsed_ms: number;
	/** The timer's reading before the call. */
	started_at_ns: number;
	/** The timer's reading after the call. */
	ended_at_ns: number;
}

/**
 * Calls `fn` once and times it until its promise resolves.
 *
 * @example
 * ```ts
 * const {result, timing} = await time_async(async () => {
 *   await fetch('https://api.fuz.dev/data');
 *   return 42;
 * });
 * console.log(`Result: ${result}, took ${time_format_adaptive(timing.elapsed_ns)}`);
 * ```
 */
export const time_async = async <T>(
	fn: () => Promise<T>,
	timer: Timer = timer_default
): Promise<{ result: T; timing: TimeResult }> => {
	const started_at_ns = timer.now();
	const result = await fn();
	const ended_at_ns = timer.now();
	const elapsed_ns = ended_at_ns - started_at_ns;

	return {
		result,
		timing: {
			elapsed_ns,
			elapsed_us: time_ns_to_us(elapsed_ns),
			elapsed_ms: time_ns_to_ms(elapsed_ns),
			started_at_ns,
			ended_at_ns
		}
	};
};

/**
 * Calls `fn` once and times it until it returns. A promise it returns isn't awaited, which is
 * what `time_async` is for.
 *
 * @example
 * ```ts
 * const {result, timing} = time_sync(() => {
 *   return expensive_computation();
 * });
 * console.log(`Result: ${result}, took ${time_format_adaptive(timing.elapsed_ns)}`);
 * ```
 */
export const time_sync = <T>(
	fn: () => T,
	timer: Timer = timer_default
): { result: T; timing: TimeResult } => {
	const started_at_ns = timer.now();
	const result = fn();
	const ended_at_ns = timer.now();
	const elapsed_ns = ended_at_ns - started_at_ns;

	return {
		result,
		timing: {
			elapsed_ns,
			elapsed_us: time_ns_to_us(elapsed_ns),
			elapsed_ms: time_ns_to_ms(elapsed_ns),
			started_at_ns,
			ended_at_ns
		}
	};
};

/**
 * Calls `fn` `iterations` times, one after another, and returns how long each call took in
 * nanoseconds, in order. There is no warmup. Every call is awaited, so the time of a
 * synchronous `fn` includes the cost of an `await`.
 *
 * @example
 * ```ts
 * import {BenchmarkStats} from '@fuzdev/fuz_util/benchmark_stats.ts';
 *
 * const timings_ns = await time_measure(async () => {
 *   await process_data();
 * }, 100);
 * const stats = new BenchmarkStats(timings_ns);
 * console.log(`Mean: ${time_format_adaptive(stats.mean_ns)}`);
 * ```
 */
export const time_measure = async (
	fn: () => unknown,
	iterations: number,
	timer: Timer = timer_default
): Promise<Array<number>> => {
	const timings: Array<number> = [];

	for (let i = 0; i < iterations; i++) {
		const started_at_ns = timer.now();
		await fn();
		const ended_at_ns = timer.now();
		timings.push(ended_at_ns - started_at_ns);
	}

	return timings;
};
