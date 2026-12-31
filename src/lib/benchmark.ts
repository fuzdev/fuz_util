/**
 * Measures how long functions take and compares them: add tasks to a `Benchmark`, run it,
 * and format the results.
 *
 * @see `docs/benchmark.md` for a guide
 *
 * @example
 * ```ts
 * import {Benchmark} from '@fuzdev/fuz_util/benchmark.ts';
 *
 * const bench = new Benchmark({
 *   duration_ms: 5000,
 *   warmup_iterations: 5,
 * });
 *
 * bench
 *   .add('slugify', () => slugify(title))
 *   .add('slugify_slower', () => slugify_slower(title));
 *
 * const results = await bench.run();
 * console.log(bench.table());
 * ```
 *
 * @module
 */

import { is_promise, wait } from './async.ts';
import { BenchmarkStats } from './benchmark_stats.ts';
import { timer_default, time_unit_detect_best, time_format } from './time.ts';
import {
	benchmark_format_table,
	benchmark_format_table_grouped,
	benchmark_format_markdown,
	benchmark_format_markdown_grouped,
	benchmark_format_json,
	benchmark_format_number,
	type BenchmarkFormatJsonOptions
} from './benchmark_format.ts';
import type {
	BenchmarkBudget,
	BenchmarkConfig,
	BenchmarkTask,
	BenchmarkResult,
	BenchmarkFormatTableOptions
} from './benchmark_types.ts';

// Default configuration values
const DEFAULT_DURATION_MS = 1000;
const DEFAULT_WARMUP_ITERATIONS = 10;
const DEFAULT_COOLDOWN_MS = 100;
/**
 * 30 and not 10, so that a slow task that stops at this floor has the samples to show a real
 * difference. In a simulation of normally distributed timings with a standard deviation of
 * 20% of each side's own mean, `benchmark_stats_compare` found a 25% slowdown significant
 * about 99% of the time at 30 samples and 65% at 10.
 */
const DEFAULT_MIN_ITERATIONS = 30;
const DEFAULT_MAX_ITERATIONS = 100_000;

/** A suite's config with its defaults, except `min_iterations`, whose default depends on the task. */
type SuiteConfig = Required<
	Omit<BenchmarkConfig, 'min_iterations' | 'on_iteration' | 'on_task_complete'>
> &
	Pick<BenchmarkConfig, 'min_iterations' | 'on_iteration' | 'on_task_complete'>;

/**
 * The budget a task runs with, its own values shadowing the suite's. The default minimum is
 * lowered to the maximum, but one that the task or the suite sets is not.
 */
const resolve_budget = (
	task: BenchmarkTask,
	suite: SuiteConfig
): Omit<BenchmarkBudget, 'async_resolved'> => {
	const max_iterations = task.max_iterations ?? suite.max_iterations;
	return {
		duration_ms: task.duration_ms ?? suite.duration_ms,
		warmup_iterations: task.warmup_iterations ?? suite.warmup_iterations,
		min_iterations:
			task.min_iterations ??
			suite.min_iterations ??
			Math.min(DEFAULT_MIN_ITERATIONS, max_iterations),
		max_iterations
	};
};

/** Range checks here and in `validate_task` are written `!(x > 0)` so that NaN fails them. */
const validate_config = (config: BenchmarkConfig): void => {
	if (config.duration_ms !== undefined && !(config.duration_ms > 0)) {
		throw new Error(`duration_ms must be positive, got ${config.duration_ms}`);
	}
	if (config.warmup_iterations !== undefined && !(config.warmup_iterations >= 0)) {
		throw new Error(`warmup_iterations must be non-negative, got ${config.warmup_iterations}`);
	}
	if (config.cooldown_ms !== undefined && !(config.cooldown_ms >= 0)) {
		throw new Error(`cooldown_ms must be non-negative, got ${config.cooldown_ms}`);
	}
	if (config.min_iterations !== undefined && !(config.min_iterations >= 1)) {
		throw new Error(`min_iterations must be at least 1, got ${config.min_iterations}`);
	}
	if (config.max_iterations !== undefined && !(config.max_iterations >= 1)) {
		throw new Error(`max_iterations must be at least 1, got ${config.max_iterations}`);
	}
	// A minimum above the default maximum isn't refused here, since each task can raise the
	// maximum. `validate_task` checks it.
	if (
		config.min_iterations !== undefined &&
		config.max_iterations !== undefined &&
		config.min_iterations > config.max_iterations
	) {
		throw new Error(
			`min_iterations (${config.min_iterations}) cannot exceed max_iterations (${
				config.max_iterations
			})`
		);
	}
};

/**
 * Checks a task's overrides, and that the minimum it runs with isn't above the maximum,
 * wherever each comes from (`resolve_budget`).
 */
const validate_task = (task: BenchmarkTask, suite: SuiteConfig): void => {
	if (task.duration_ms !== undefined && !(task.duration_ms > 0)) {
		throw new Error(`task "${task.name}" duration_ms must be positive, got ${task.duration_ms}`);
	}
	if (task.warmup_iterations !== undefined && !(task.warmup_iterations >= 0)) {
		throw new Error(
			`task "${task.name}" warmup_iterations must be non-negative, got ${task.warmup_iterations}`
		);
	}
	if (task.min_iterations !== undefined && !(task.min_iterations >= 1)) {
		throw new Error(
			`task "${task.name}" min_iterations must be at least 1, got ${task.min_iterations}`
		);
	}
	if (task.max_iterations !== undefined && !(task.max_iterations >= 1)) {
		throw new Error(
			`task "${task.name}" max_iterations must be at least 1, got ${task.max_iterations}`
		);
	}
	const { min_iterations, max_iterations } = resolve_budget(task, suite);
	if (min_iterations > max_iterations) {
		throw new Error(
			`task "${task.name}" effective min_iterations (${
				min_iterations
			}) cannot exceed effective max_iterations (${max_iterations})`
		);
	}
};

/**
 * Calls `fn` repeatedly to warm up the JIT and caches before it's measured, and finds out
 * whether its calls need to be awaited.
 *
 * Without `async_hint` the first call decides, by whether it returns a promise. So `fn` is
 * called once even when `iterations` is 0.
 *
 * @param async_hint - used and returned in place of the detected value. When false, promises
 *   that `fn` returns aren't awaited.
 * @returns whether to await the calls
 */
export const benchmark_warmup = async (
	fn: () => unknown,
	iterations: number,
	async_hint?: boolean
): Promise<boolean> => {
	if (async_hint !== undefined) {
		for (let i = 0; i < iterations; i++) {
			const result = fn();
			if (async_hint && is_promise(result)) {
				await result;
			}
		}
		return async_hint;
	}

	// Detect on first iteration. Force at least one call even if iterations=0,
	// otherwise async fns are silently misclassified as sync (timings would
	// measure only the synchronous prelude, and a rejection would go unhandled).
	const total = iterations < 1 ? 1 : iterations;
	let detected_async = false;
	for (let i = 0; i < total; i++) {
		const result = fn();
		if (i === 0) {
			detected_async = is_promise(result);
		}
		if (detected_async && is_promise(result)) {
			await result;
		}
	}
	return detected_async;
};

/** A suite of tasks to measure one after another, and the results of its last run. */
export class Benchmark {
	readonly #config: SuiteConfig;
	readonly #tasks: Array<BenchmarkTask> = [];
	#results: Array<BenchmarkResult> = [];

	/**
	 * @throws Error if a value in `config` is out of range, or it sets both iteration limits
	 * and `min_iterations` is above `max_iterations`
	 */
	constructor(config: BenchmarkConfig = {}) {
		validate_config(config);
		this.#config = {
			duration_ms: config.duration_ms ?? DEFAULT_DURATION_MS,
			warmup_iterations: config.warmup_iterations ?? DEFAULT_WARMUP_ITERATIONS,
			cooldown_ms: config.cooldown_ms ?? DEFAULT_COOLDOWN_MS,
			min_iterations: config.min_iterations,
			max_iterations: config.max_iterations ?? DEFAULT_MAX_ITERATIONS,
			timer: config.timer ?? timer_default,
			on_iteration: config.on_iteration,
			on_task_complete: config.on_task_complete
		};
	}

	/**
	 * Adds a task, as a name and a function or as a `BenchmarkTask` with more options.
	 *
	 * @throws Error if the suite has a task with this name, an option is out of range, or
	 * `min_iterations` is above `max_iterations`, each being the task's own or else the suite's
	 *
	 * @example
	 * ```ts
	 * bench.add('simple', () => fn());
	 *
	 * // Or with setup/teardown:
	 * bench.add({
	 *   name: 'with setup',
	 *   fn: () => process(data),
	 *   setup: () => { data = load() },
	 *   teardown: () => { cleanup() },
	 * });
	 * ```
	 */
	add(name: string, fn: () => unknown): this;
	add(task: BenchmarkTask): this;
	add(name_or_task: string | BenchmarkTask, fn?: () => unknown): this {
		const task_name = typeof name_or_task === 'string' ? name_or_task : name_or_task.name;

		// Validate unique task names
		if (this.#tasks.some((t) => t.name === task_name)) {
			throw new Error(`Task "${task_name}" already exists`);
		}

		let task: BenchmarkTask;
		if (typeof name_or_task === 'string') {
			if (!fn) throw new Error('Function required when name is string');
			task = { name: name_or_task, fn };
		} else {
			task = name_or_task;
		}

		validate_task(task, this.#config);
		this.#tasks.push(task);
		return this;
	}

	/** @throws Error if the suite has no task with this name */
	remove(name: string): this {
		const index = this.#tasks.findIndex((t) => t.name === name);
		if (index === -1) {
			throw new Error(`Task "${name}" not found`);
		}
		this.#tasks.splice(index, 1);
		return this;
	}

	/**
	 * Runs the tasks one at a time, in the order they were added, and replaces the results of
	 * the run before. When a task throws, this rejects with its error, the tasks after it
	 * don't run, and `results` has the ones that finished. An error from `teardown` is dropped
	 * when the task threw another before it.
	 *
	 * The tasks share a process, so code they have in common is still cold for the first of
	 * them. That can raise its mean, mostly when it takes few samples with little warmup. To
	 * avoid it, add a throwaway task first, or run twice and use the second results.
	 *
	 * @returns the array that `table` and the other formatters read, so sorting it in place
	 *   changes the order they print. `results` returns a copy.
	 */
	async run(): Promise<Array<BenchmarkResult>> {
		this.#results = [];

		// Determine which tasks to run
		const has_only = this.#tasks.some((t) => t.only && !t.skip);
		const tasks_to_run = this.#tasks.filter((t) => {
			if (t.skip) return false;
			if (has_only) return t.only;
			return true;
		});

		for (let i = 0; i < tasks_to_run.length; i++) {
			const task = tasks_to_run[i]!;
			const result = await this.#run_task(task);
			this.#results.push(result);

			// Call on_task_complete callback
			this.#config.on_task_complete?.(result, i, tasks_to_run.length);

			// Cooldown between tasks (skip after last task)
			if (this.#config.cooldown_ms > 0 && i < tasks_to_run.length - 1) {
				await wait(this.#config.cooldown_ms);
			}
		}

		return this.#results;
	}

	async #run_task(task: BenchmarkTask): Promise<BenchmarkResult> {
		const budget = resolve_budget(task, this.#config);
		const { duration_ms, warmup_iterations, min_iterations, max_iterations } = budget;

		// Locals to avoid per-iteration property lookups in the un-optimized path.
		// `timer` and `on_iteration` come from the readonly `#config`, so they're
		// stable for the suite's lifetime.
		const { timer, on_iteration } = this.#config;

		const suite_start_ns = timer.now();

		// Pre-allocate array to avoid GC pressure during measurement
		const timings_ns: Array<number> = new Array(max_iterations);
		let timing_count = 0;

		// Declared outside the `try` because `result.budget` needs it.
		let async_resolved = false;

		try {
			// Setup
			if (task.setup) {
				await task.setup();
			}

			// Capture after setup so setup can still mutate task.fn / task.name.
			const { fn, name } = task;

			// Warmup and detect async. The resolved boolean (not `task.async`) is
			// what the loop actually used; we persist it into `result.budget`
			// below so baseline comparison can detect an async-classification
			// flip between runs as methodology drift.
			async_resolved = await benchmark_warmup(fn, warmup_iterations, task.async);

			// Measurement phase
			const target_time_ns = duration_ms * 1_000_000; // Convert ms to ns

			let aborted = false as boolean; // widen — closure-only assignment doesn't widen for CFA
			const abort = (): void => {
				aborted = true;
			};
			const measurement_start_ns = timer.now();

			// Use separate code paths for sync vs async for better performance
			if (async_resolved) {
				// Async code path - await each iteration
				// eslint-disable-next-line no-unmodified-loop-condition
				while (timing_count < max_iterations && !aborted) {
					const iter_start_ns = timer.now();
					await fn();
					const iter_end_ns = timer.now();
					timings_ns[timing_count++] = iter_end_ns - iter_start_ns;
					on_iteration?.(name, timing_count, abort);

					const total_elapsed_ns = iter_end_ns - measurement_start_ns;
					if (timing_count >= min_iterations && total_elapsed_ns >= target_time_ns) {
						break;
					}
				}
			} else {
				// Sync code path - no promise checking overhead
				// eslint-disable-next-line no-unmodified-loop-condition
				while (timing_count < max_iterations && !aborted) {
					const iter_start_ns = timer.now();
					fn();
					const iter_end_ns = timer.now();
					timings_ns[timing_count++] = iter_end_ns - iter_start_ns;
					on_iteration?.(name, timing_count, abort);

					const total_elapsed_ns = iter_end_ns - measurement_start_ns;
					if (timing_count >= min_iterations && total_elapsed_ns >= target_time_ns) {
						break;
					}
				}
			}
		} catch (error) {
			try {
				await task.teardown?.();
			} catch {
				// the first error is the one to report
			}
			throw error;
		}
		await task.teardown?.();

		// Right-size: `length =` doesn't reliably shrink V8's backing store, so
		// we copy and let the over-allocated original GC.
		const trimmed_timings = timings_ns.slice(0, timing_count);

		const suite_end_ns = timer.now();
		const total_time_ms = (suite_end_ns - suite_start_ns) / 1_000_000; // Convert back to ms for display

		// Analyze results
		const stats = new BenchmarkStats(trimmed_timings);

		return {
			name: task.name,
			stats,
			iterations: timing_count,
			total_time_ms,
			timings_ns: trimmed_timings,
			budget: { ...budget, async_resolved }
		};
	}

	/**
	 * The results as a text table, or one table per group (`benchmark_format_table`,
	 * `benchmark_format_table_grouped`).
	 *
	 * @example
	 * ```ts
	 * console.log(bench.table());
	 *
	 * // one table per group
	 * console.log(bench.table({
	 *   groups: [
	 *     { name: 'FAST PATHS', filter: (r) => r.name.includes('fast') },
	 *     { name: 'SLOW PATHS', filter: (r) => r.name.includes('slow') },
	 *   ]
	 * }));
	 * ```
	 */
	table(options?: BenchmarkFormatTableOptions): string {
		return options?.groups
			? benchmark_format_table_grouped(this.#results, options.groups)
			: benchmark_format_table(this.#results);
	}

	/**
	 * The results as a Markdown table, or one table per group (`benchmark_format_markdown`,
	 * `benchmark_format_markdown_grouped`).
	 *
	 * @example
	 * ```ts
	 * console.log(bench.markdown());
	 *
	 * // one table per group, the first compared against a chosen task
	 * console.log(bench.markdown({
	 *   groups: [
	 *     { name: 'Format', filter: (r) => r.name.startsWith('format/'), baseline: 'format/prettier' },
	 *     { name: 'Parse', filter: (r) => r.name.startsWith('parse/') },
	 *   ]
	 * }));
	 * ```
	 */
	markdown(options?: BenchmarkFormatTableOptions): string {
		return options?.groups
			? benchmark_format_markdown_grouped(this.#results, options.groups)
			: benchmark_format_markdown(this.#results);
	}

	/** The results as JSON (`benchmark_format_json`). */
	json(options?: BenchmarkFormatJsonOptions): string {
		return benchmark_format_json(this.#results, options);
	}

	/** The results of the last run, in a new array. It's empty before the first run. */
	results(): Array<BenchmarkResult> {
		return [...this.#results];
	}

	get has_results(): boolean {
		return this.#results.length > 0;
	}

	results_by_name(): Map<string, BenchmarkResult> {
		return new Map(this.#results.map((r) => [r.name, r]));
	}

	/** Drops the results and keeps the tasks. */
	reset(): this {
		this.#results = [];
		return this;
	}

	/** Drops the results and the tasks. */
	clear(): this {
		this.#results = [];
		this.#tasks.length = 0;
		return this;
	}

	/**
	 * The fastest and slowest tasks and the ratio between them, as three lines of text. With
	 * a single result it's the first line alone, and with none it's `No results`. The ratio is
	 * left out when the slowest task has no valid timings, which counts as 0 ops/sec.
	 *
	 * @example
	 * ```ts
	 * console.log(bench.summary());
	 * // Fastest: slugify_v2 (1,285,347.04 ops/sec, 0.78μs per op)
	 * // Slowest: slugify (252,972.43 ops/sec, 3.95μs per op)
	 * // Speed difference: 5.08x
	 * ```
	 */
	summary(): string {
		if (this.#results.length === 0) return 'No results';

		const fastest = this.#results.reduce((a, b) =>
			a.stats.ops_per_second > b.stats.ops_per_second ? a : b
		);

		const slowest = this.#results.reduce((a, b) =>
			a.stats.ops_per_second < b.stats.ops_per_second ? a : b
		);

		// Detect best unit for consistent display
		const mean_times = this.#results.map((r) => r.stats.mean_ns);
		const unit = time_unit_detect_best(mean_times);

		const lines: Array<string> = [];
		lines.push(
			`Fastest: ${fastest.name} (${benchmark_format_number(
				fastest.stats.ops_per_second
			)} ops/sec, ${time_format(fastest.stats.mean_ns, unit)} per op)`
		);

		if (this.#results.length > 1) {
			lines.push(
				`Slowest: ${slowest.name} (${benchmark_format_number(
					slowest.stats.ops_per_second
				)} ops/sec, ${time_format(slowest.stats.mean_ns, unit)} per op)`
			);
			if (slowest.stats.ops_per_second > 0) {
				const ratio = fastest.stats.ops_per_second / slowest.stats.ops_per_second;
				lines.push(`Speed difference: ${ratio.toFixed(2)}x`);
			}
		}

		return lines.join('\n');
	}
}
