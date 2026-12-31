import type { BenchmarkStats } from './benchmark_stats.ts';
import type { Timer } from './time.ts';

/**
 * The suite-level options of `Benchmark`, some of which a `BenchmarkTask` can override.
 */
export interface BenchmarkConfig {
	/**
	 * How long to measure each task, in milliseconds. This is a target: a slow task runs
	 * past it to reach `min_iterations`, and a fast one stops short of it at
	 * `max_iterations`, which with the defaults happens below about 10μs per call. Time
	 * spent in `on_iteration` counts toward it.
	 * @default 1000
	 */
	duration_ms?: number;

	/**
	 * How many times to call the function before measuring, to warm up the JIT and
	 * caches. At 0 it's still called once, to detect whether it's async, unless the
	 * task sets `async`.
	 * @default 10
	 */
	warmup_iterations?: number;

	/**
	 * How long to wait between tasks, in milliseconds, so that what one leaves behind
	 * (garbage, heat) disturbs the next less. It doesn't scale with the task before it,
	 * so a suite that mixes heavy and light tasks may need more.
	 * @default 100
	 */
	cooldown_ms?: number;

	/**
	 * The fewest iterations to measure, however far past `duration_ms` that goes. An abort
	 * from `on_iteration` still stops a task sooner.
	 *
	 * With fewer samples, comparisons tend to miss more real differences. With a single
	 * sample no difference is significant.
	 * @default 30, or the task's `max_iterations` when that is lower
	 */
	min_iterations?: number;

	/**
	 * The most iterations to measure. Each task allocates an array of this length before
	 * it runs, so a value far above what gets filled can waste memory, and one that isn't a
	 * valid array length, such as `Infinity`, makes `Benchmark.run` reject with a `RangeError`.
	 * @default 100_000
	 */
	max_iterations?: number;

	/** @default timer_default */
	timer?: Timer;

	/**
	 * Called after each measured iteration, to log progress, collect garbage
	 * (`docs/benchmark.md` §Garbage Collection Control), or stop early. Its time isn't
	 * part of any iteration's timing but does count toward `duration_ms`, so a slow
	 * callback leaves room for fewer iterations. A promise it returns isn't awaited.
	 *
	 * @param iteration - 1-based
	 * @param abort - stops measuring this task, even below `min_iterations`
	 */
	on_iteration?: (task_name: string, iteration: number, abort: () => void) => void;

	/**
	 * Called after each task completes. A promise it returns isn't awaited.
	 *
	 * @param index - 0-based
	 * @param total - how many tasks this run includes, so not the skipped ones
	 */
	on_task_complete?: (result: BenchmarkResult, index: number, total: number) => void;
}

/**
 * A benchmark task to execute.
 *
 * `duration_ms`, `warmup_iterations`, `min_iterations`, and `max_iterations` override
 * the suite's `BenchmarkConfig` for this task alone, for one that is much faster or
 * slower than the others.
 *
 * Between tasks with different overrides, compare means (the `vs Best` column) and not
 * percentiles: the `p99` of 30 samples falls between the two slowest, and the `p99` of
 * 50000 doesn't. Keep `warmup_iterations` comparable too, since a task that is still
 * warming up while it's measured gets a higher mean.
 */
export interface BenchmarkTask {
	/** Unique in the suite, and what a baseline matches tasks by. */
	name: string;

	/**
	 * The function to measure, sync or async. Its result is discarded. An error it throws
	 * ends the whole run.
	 */
	fn: () => unknown;

	/**
	 * Runs once before the warmup, outside the timings. The task's `fn`, `name`, and
	 * `async` are read after it, so it can replace them. The budget overrides are read
	 * before it.
	 */
	setup?: () => void | Promise<void>;

	/** Runs once after measuring, outside the timings, even when `setup` or `fn` throws. */
	teardown?: () => void | Promise<void>;

	/** Leaves this task out of the run, even when it's marked `only`. */
	skip?: boolean;

	/** When any task that isn't skipped sets this, tasks without it don't run. */
	only?: boolean;

	/**
	 * Whether to await each call. By default the first call decides, by whether it
	 * returns a promise.
	 *
	 * Set `true` for a function that returns a promise only sometimes. Otherwise, when its
	 * first call returns synchronously, no later promise is awaited: the timings miss the
	 * asynchronous work, and a rejection goes unhandled.
	 *
	 * On a sync function, `true` adds the cost of an `await` to every timing, which
	 * matters for one that takes well under a microsecond.
	 */
	async?: boolean;

	/** Overrides `BenchmarkConfig.duration_ms`. */
	duration_ms?: number;

	/** Overrides `BenchmarkConfig.warmup_iterations`. */
	warmup_iterations?: number;

	/**
	 * Overrides `BenchmarkConfig.min_iterations`. Raise it to guarantee a slow task enough
	 * samples for its percentiles and comparisons.
	 */
	min_iterations?: number;

	/** Overrides `BenchmarkConfig.max_iterations`. */
	max_iterations?: number;
}

/**
 * The time budget a task ran with, its overrides applied to the suite's defaults.
 * Baselines store it, and `benchmark_baseline_compare` lists a task under
 * `methodology_changed` when any field differs.
 *
 * A field added here also goes in `BenchmarkBaselineBudget` and `benchmark_budget_diff`,
 * both in `benchmark_baseline.ts`, or comparisons miss its changes. Raise
 * `BASELINE_VERSION` there too, since stored baselines lack the field. No type error
 * says so.
 */
export interface BenchmarkBudget {
	duration_ms: number;
	warmup_iterations: number;
	min_iterations: number;
	max_iterations: number;
	/** Whether the calls were awaited, as `BenchmarkTask.async` set or the first call decided. */
	async_resolved: boolean;
}

export interface BenchmarkResult {
	name: string;

	stats: BenchmarkStats;

	/** How many iterations were measured, not counting the warmup. */
	iterations: number;

	/** Time for the whole task in milliseconds: setup, warmup, measurement, and teardown. */
	total_time_ms: number;

	/** Each iteration's time in nanoseconds, in the order they ran, outliers included. */
	timings_ns: Array<number>;

	budget: BenchmarkBudget;
}

export interface BenchmarkFormatTableOptions {
	/**
	 * Splits the results into one table per group, in this order. A result appears in
	 * every group whose `filter` accepts it, or under "Other" when none does. A group with
	 * no results is left out.
	 */
	groups?: Array<BenchmarkGroup>;
}

export interface BenchmarkGroup {
	name: string;

	/** Optional description shown below the group name */
	description?: string;

	filter: (result: BenchmarkResult) => boolean;

	/**
	 * Name of the task that the group's "vs" column compares against, by default the
	 * fastest. Formatting throws when the group has results but none with this name.
	 */
	baseline?: string;
}
