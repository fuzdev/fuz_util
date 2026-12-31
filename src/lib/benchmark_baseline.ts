/**
 * Benchmark baselines: build one from results, serialize and parse it, and
 * compare results against it for regression detection. Callers do the file I/O.
 *
 * @module
 */

import * as s from '@fuzdev/fuz_schema/schema.ts';

import type { BenchmarkResult } from './benchmark_types.ts';
import {
	benchmark_stats_compare,
	type BenchmarkComparison,
	type BenchmarkStatsComparable
} from './benchmark_stats.ts';
import type { Result } from './result.ts';
import { to_error_message } from './error.ts';
import { stats_confidence_interval_from_summary, stats_cv } from './stats.ts';

/**
 * The stored format's version. Raise it when baselines already stored would no longer
 * read correctly: `benchmark_baseline_parse` refuses any other version.
 */
const BASELINE_VERSION = 4;

/** The stored form of `BenchmarkBudget`, field for field. */
const BenchmarkBaselineBudget = s.strip_object({
	duration_ms: s.number,
	warmup_iterations: s.number,
	min_iterations: s.number,
	max_iterations: s.number,
	async_resolved: s.boolean
});

/**
 * One task in a stored baseline. Its stats mean what they do on `BenchmarkStats`, which
 * says which of them leave outliers out.
 */
export const BenchmarkBaselineEntry = s.strip_object({
	name: s.string,
	mean_ns: s.number,
	p50_ns: s.number,
	std_dev_ns: s.number,
	min_ns: s.number,
	max_ns: s.number,
	p75_ns: s.number,
	p90_ns: s.number,
	p95_ns: s.number,
	p99_ns: s.number,
	ops_per_second: s.number,
	sample_size: s.number,
	outlier_ratio: s.number,
	budget: BenchmarkBaselineBudget
});
export type BenchmarkBaselineEntry = s.Infer<typeof BenchmarkBaselineEntry>;

/**
 * A stored set of benchmark results, made by `benchmark_baseline_create`. `timestamp` is
 * an ISO 8601 string, and `metadata` is the caller's own (see
 * `BenchmarkBaselineCreateOptions.metadata`).
 */
export const BenchmarkBaseline = s.strip_object({
	version: s.number,
	timestamp: s.pipe(
		s.string,
		s.check((v: string) => !Number.isNaN(Date.parse(v)), 'a date and time')
	),
	git_commit: s.nullable(s.string),
	git_branch: s.nullable(s.string),
	runtime_version: s.string,
	entries: s.array(BenchmarkBaselineEntry),
	metadata: s.optional(s.record(s.unknown))
});
export type BenchmarkBaseline = s.Infer<typeof BenchmarkBaseline>;

export interface BenchmarkBaselineCreateOptions {
	/** The commit measured, null when unknown. */
	git_commit: string | null;
	/** The branch measured, null when unknown. */
	git_branch: string | null;
	/** The JS runtime's version, like `process.version` on Node. */
	runtime_version: string;
	/**
	 * Context about the whole run for the caller's own use, such as the corpus, dependency
	 * versions, or hardware. It's stored as JSON and comes back as
	 * `BenchmarkBaselineComparisonResult.baseline_metadata`. `benchmark_baseline_compare`
	 * doesn't interpret it, so noticing a mismatch is up to the caller.
	 */
	metadata?: Record<string, unknown>;
}

/**
 * Why `benchmark_baseline_parse` found no usable baseline.
 */
export interface BenchmarkBaselineParseError {
	/** `invalid` is text that isn't a baseline, `version_mismatch` one written by another version. */
	kind: 'invalid' | 'version_mismatch';
	message: string;
}

export interface BenchmarkBaselineCompareOptions {
	/** The JS runtime's version, compared against the baseline's. */
	runtime_version: string;
	/**
	 * How many times slower a task must be to count as a regression, so 1.2 means at least
	 * 20% slower. A smaller slowdown counts as unchanged. `min_percent_difference` applies
	 * too, so with its default a threshold of 1.1 or less has no effect.
	 * @default 1
	 */
	regression_threshold?: number;
	/**
	 * Sets `baseline_stale` when the baseline is more than this many days old. By default
	 * it's never set.
	 */
	staleness_warning_days?: number;
	/**
	 * The smallest difference between the two means that counts as a change, faster or
	 * slower, as a fraction of the faster mean: 0.1 is 10%. Passed to
	 * `benchmark_stats_compare`.
	 * @default 0.1
	 */
	min_percent_difference?: number;
	/**
	 * Sets `noise_warning` on a task when the coefficient of variation
	 * (`std_dev_ns / mean_ns`) of either side is at least this. The default is meant to catch
	 * interference from the system, like background load. Lower it, to 0.15 for example, for
	 * functions that take less than a microsecond, and raise it for workloads that always
	 * vary more.
	 * @default 0.3
	 */
	noise_warning_cv_threshold?: number;
	/**
	 * Sets `noise_warning` on a task when the fraction of timings removed as outliers on
	 * either side is at least this. Raise it for benchmarks where outliers are expected,
	 * such as ones that allocate heavily or do async I/O.
	 * @default 0.1
	 */
	noise_warning_outlier_ratio_threshold?: number;
}

/**
 * What `benchmark_baseline_compare` found. Each task it could compare is in exactly one of
 * `regressions`, `improvements`, `unchanged`, and `methodology_changed`.
 */
export interface BenchmarkBaselineComparisonResult {
	/**
	 * False when the baseline passed was null. The other `baseline_*` fields are then null
	 * or false, and every task is in `new_tasks`.
	 */
	baseline_found: boolean;
	baseline_timestamp: string | null;
	/** Null when there is no baseline, or when it records no commit. */
	baseline_commit: string | null;
	/** Fractional, not rounded to whole days. */
	baseline_age_days: number | null;
	/** Whether the baseline is older than `staleness_warning_days`, false when that isn't set. */
	baseline_stale: boolean;
	baseline_runtime_version: string | null;
	/** The `runtime_version` passed in the options. */
	current_runtime_version: string;
	/**
	 * Whether the baseline was made on another runtime version. Tasks are compared the same
	 * either way, so a difference may come from the runtime and not the code.
	 */
	runtime_version_changed: boolean;
	/** The baseline's `metadata`, null when it has none. */
	baseline_metadata: Record<string, unknown> | null;
	/**
	 * Every task in `regressions`, `improvements`, and `unchanged`, in the order of the
	 * results passed. Tasks in `methodology_changed` aren't here, so totals taken over this
	 * array don't mix in their misleading numbers.
	 */
	comparisons: Array<BenchmarkBaselineTaskComparison>;
	/**
	 * Tasks significantly slower than the baseline, at or above `regression_threshold`,
	 * sorted by `percent_difference`, largest first.
	 */
	regressions: Array<BenchmarkBaselineTaskComparison>;
	/**
	 * Tasks significantly faster than the baseline, sorted by `percent_difference`, largest
	 * first.
	 */
	improvements: Array<BenchmarkBaselineTaskComparison>;
	/**
	 * Tasks with no significant difference, or with a slowdown below `regression_threshold`.
	 * With a single sample on either side no difference is significant, however large.
	 */
	unchanged: Array<BenchmarkBaselineTaskComparison>;
	/**
	 * Tasks whose `budget` differs from the baseline's, sorted by name. Save the baseline
	 * again under the new budget to compare them.
	 */
	methodology_changed: Array<BenchmarkBaselineTaskComparison>;
	/**
	 * Tasks the baseline has no entry for. That includes a task that had no valid samples
	 * when the baseline was made.
	 */
	new_tasks: Array<string>;
	/** Tasks in baseline but not in current run, or that collected no valid samples in it */
	removed_tasks: Array<string>;
}

export interface BenchmarkBaselineTaskComparison {
	name: string;
	baseline: BenchmarkBaselineEntry;
	current: BenchmarkBaselineEntry;
	/**
	 * The means compared, with the baseline as `a` and the current run as `b`, so a `faster`
	 * of `'a'` means the task got slower.
	 *
	 * When `methodology_changed` is true, don't rely on any field here: the two sides ran
	 * under different budgets, and a difference may come from that.
	 */
	comparison: BenchmarkComparison;
	/**
	 * Whether the two sides' budgets differ, which puts the task in the result's
	 * `methodology_changed` list and no other.
	 */
	methodology_changed: boolean;
	/**
	 * Whether the timings were noisy enough to doubt `comparison.significant`: `max_cv` has
	 * reached `noise_warning_cv_threshold`, or `max_outlier_ratio` has reached
	 * `noise_warning_outlier_ratio_threshold`. It doesn't affect which list the task is in.
	 *
	 * Outliers are checked separately because `max_cv` is taken after they are removed, so it
	 * can look low on a noisy run.
	 */
	noise_warning: boolean;
	/** The larger of the two sides' coefficients of variation, `std_dev_ns / mean_ns`. */
	max_cv: number;
	/** The larger of the two sides' `outlier_ratio`. */
	max_outlier_ratio: number;
}

const results_to_entries = (results: Array<BenchmarkResult>): Array<BenchmarkBaselineEntry> => {
	return results.map((r) => ({
		name: r.name,
		mean_ns: r.stats.mean_ns,
		p50_ns: r.stats.p50_ns,
		std_dev_ns: r.stats.std_dev_ns,
		min_ns: r.stats.min_ns,
		max_ns: r.stats.max_ns,
		p75_ns: r.stats.p75_ns,
		p90_ns: r.stats.p90_ns,
		p95_ns: r.stats.p95_ns,
		p99_ns: r.stats.p99_ns,
		ops_per_second: r.stats.ops_per_second,
		sample_size: r.stats.sample_size,
		outlier_ratio: r.stats.outlier_ratio,
		budget: r.budget
	}));
};

export type BenchmarkBudgetDiffEntry =
	| {
			field: 'duration_ms' | 'warmup_iterations' | 'min_iterations' | 'max_iterations';
			baseline: number;
			current: number;
	  }
	| { field: 'async_resolved'; baseline: boolean; current: boolean };

/** The fields that differ between two budgets, with both values. Empty when they are the same. */
export const benchmark_budget_diff = (
	baseline: BenchmarkBaselineEntry['budget'],
	current: BenchmarkBaselineEntry['budget']
): Array<BenchmarkBudgetDiffEntry> => {
	const diff: Array<BenchmarkBudgetDiffEntry> = [];
	if (baseline.duration_ms !== current.duration_ms) {
		diff.push({
			field: 'duration_ms',
			baseline: baseline.duration_ms,
			current: current.duration_ms
		});
	}
	if (baseline.warmup_iterations !== current.warmup_iterations) {
		diff.push({
			field: 'warmup_iterations',
			baseline: baseline.warmup_iterations,
			current: current.warmup_iterations
		});
	}
	if (baseline.min_iterations !== current.min_iterations) {
		diff.push({
			field: 'min_iterations',
			baseline: baseline.min_iterations,
			current: current.min_iterations
		});
	}
	if (baseline.max_iterations !== current.max_iterations) {
		diff.push({
			field: 'max_iterations',
			baseline: baseline.max_iterations,
			current: current.max_iterations
		});
	}
	if (baseline.async_resolved !== current.async_resolved) {
		diff.push({
			field: 'async_resolved',
			baseline: baseline.async_resolved,
			current: current.async_resolved
		});
	}
	return diff;
};

/**
 * Builds a baseline from benchmark results, stamped with the current time.
 *
 * The suite's `timer`, `cooldown_ms`, and `on_iteration` aren't recorded, so
 * `benchmark_baseline_compare` can't detect a change to them. Keep them the same across
 * runs that will be compared.
 *
 * A task with no valid samples (`sample_size` 0) is left out, since its NaN
 * stats can't survive JSON, so a later comparison reports it as new.
 *
 * @example
 * ```ts
 * const baseline = benchmark_baseline_create(bench.results(), {
 *   git_commit: null,
 *   git_branch: null,
 *   runtime_version: process.version,
 * });
 * await writeFile(file, benchmark_baseline_serialize(baseline));
 * ```
 */
export const benchmark_baseline_create = (
	results: Array<BenchmarkResult>,
	options: BenchmarkBaselineCreateOptions
): BenchmarkBaseline => ({
	version: BASELINE_VERSION,
	timestamp: new Date().toISOString(),
	git_commit: options.git_commit,
	git_branch: options.git_branch,
	runtime_version: options.runtime_version,
	entries: results_to_entries(results.filter((r) => r.stats.sample_size > 0)),
	...(options.metadata !== undefined ? { metadata: options.metadata } : {})
});

/**
 * Serializes a baseline as the text to store, which `benchmark_baseline_parse` reads back.
 * A baseline from tasks run with an infinite budget, such as `duration_ms: Infinity`,
 * doesn't read back: JSON has no infinity, so the parse refuses the text as `invalid`.
 */
export const benchmark_baseline_serialize = (baseline: BenchmarkBaseline): string =>
	JSON.stringify(baseline, null, '\t');

/**
 * Parses stored baseline text. A caller with no usable baseline usually says
 * why and compares against null, as with no file at all; replacing the file is
 * up to the caller.
 */
export const benchmark_baseline_parse = (
	text: string
): Result<{ baseline: BenchmarkBaseline }, BenchmarkBaselineParseError> => {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (error) {
		return { ok: false, kind: 'invalid', message: to_error_message(error) };
	}
	// the version goes first, since another version's file can fail this one's schema
	const version = (data as { version?: unknown } | null)?.version;
	if (typeof version === 'number' && version !== BASELINE_VERSION) {
		return {
			ok: false,
			kind: 'version_mismatch',
			message: `got version ${version}, expected ${BASELINE_VERSION}`
		};
	}
	const parsed = s.parse(BenchmarkBaseline, data);
	if (!parsed.ok) {
		return { ok: false, kind: 'invalid', message: parsed.issues.map(s.format_issue).join('; ') };
	}
	return { ok: true, baseline: parsed.value };
};

/**
 * Compares benchmark results with a baseline, matching tasks by name, so a renamed task is
 * reported as one removed and one new. A task counts as a regression or an improvement only
 * when `benchmark_stats_compare` finds the difference significant.
 *
 * @param baseline - the baseline to compare against, null when there is none
 *
 * @example
 * ```ts
 * const comparison = benchmark_baseline_compare(bench.results(), baseline, {
 *   runtime_version: process.version,
 *   regression_threshold: 1.2, // only flag regressions 20% or more slower
 *   staleness_warning_days: 7,
 * });
 * if (comparison.regressions.length > 0) {
 *   console.log(benchmark_baseline_format(comparison));
 *   process.exit(1);
 * }
 * ```
 */
export const benchmark_baseline_compare = (
	results: Array<BenchmarkResult>,
	baseline: BenchmarkBaseline | null,
	options: BenchmarkBaselineCompareOptions
): BenchmarkBaselineComparisonResult => {
	const current_runtime_version = options.runtime_version;
	const regression_threshold = options.regression_threshold ?? 1.0;
	// Calibrated for general system-noise contamination (thermal throttling,
	// background load). See `noise_warning_cv_threshold` doc for tuning notes.
	const noise_warning_cv_threshold = options.noise_warning_cv_threshold ?? 0.3;
	// 0.1 fires well below the ratio of 0.3 at which `stats_outliers_mad` decides it
	// removed too much and loosens its threshold (`DEFAULT_OUTLIER_RATIO_HIGH`).
	const noise_warning_outlier_ratio_threshold =
		options.noise_warning_outlier_ratio_threshold ?? 0.1;

	if (!baseline) {
		return {
			baseline_found: false,
			baseline_timestamp: null,
			baseline_commit: null,
			baseline_age_days: null,
			baseline_stale: false,
			baseline_runtime_version: null,
			current_runtime_version,
			runtime_version_changed: false,
			baseline_metadata: null,
			comparisons: [],
			regressions: [],
			improvements: [],
			unchanged: [],
			methodology_changed: [],
			new_tasks: results.map((r) => r.name),
			removed_tasks: []
		};
	}

	// Calculate baseline age
	const baseline_date = new Date(baseline.timestamp);
	const now = new Date();
	const baseline_age_days = (now.getTime() - baseline_date.getTime()) / (1000 * 60 * 60 * 24);
	const baseline_stale =
		options.staleness_warning_days !== undefined &&
		baseline_age_days > options.staleness_warning_days;

	const current_entries = results_to_entries(results);
	const baseline_map = new Map(baseline.entries.map((e) => [e.name, e]));
	const current_map = new Map(current_entries.map((e) => [e.name, e]));

	const comparisons: Array<BenchmarkBaselineTaskComparison> = [];
	const regressions: Array<BenchmarkBaselineTaskComparison> = [];
	const improvements: Array<BenchmarkBaselineTaskComparison> = [];
	const unchanged: Array<BenchmarkBaselineTaskComparison> = [];
	const methodology_changed: Array<BenchmarkBaselineTaskComparison> = [];
	const new_tasks: Array<string> = [];
	const removed_tasks: Array<string> = [];

	// Compare tasks that exist in both
	for (const current of current_entries) {
		const baseline_entry = baseline_map.get(current.name);
		if (!baseline_entry) {
			new_tasks.push(current.name);
			continue;
		}

		// measured nothing this run, so its NaN stats can't be compared
		if (current.sample_size === 0) {
			removed_tasks.push(current.name);
			continue;
		}

		// Create minimal stats objects for comparison
		const baseline_stats: BenchmarkStatsComparable = {
			mean_ns: baseline_entry.mean_ns,
			std_dev_ns: baseline_entry.std_dev_ns,
			sample_size: baseline_entry.sample_size,
			confidence_interval_ns: stats_confidence_interval_from_summary(
				baseline_entry.mean_ns,
				baseline_entry.std_dev_ns,
				baseline_entry.sample_size
			)
		};
		const current_stats: BenchmarkStatsComparable = {
			mean_ns: current.mean_ns,
			std_dev_ns: current.std_dev_ns,
			sample_size: current.sample_size,
			confidence_interval_ns: stats_confidence_interval_from_summary(
				current.mean_ns,
				current.std_dev_ns,
				current.sample_size
			)
		};

		const comparison = benchmark_stats_compare(baseline_stats, current_stats, {
			min_percent_difference: options.min_percent_difference
		});

		const budget_diff = benchmark_budget_diff(baseline_entry.budget, current.budget);
		const is_methodology_changed = budget_diff.length > 0;

		// Recompute cv at comparison time from persisted `mean_ns` /
		// `std_dev_ns`. We don't persist `cv` directly because it's a pure
		// function of those two values — keeping it derived means the
		// recomputation can't drift from the source values.
		const baseline_cv = stats_cv(baseline_entry.mean_ns, baseline_entry.std_dev_ns);
		const current_cv = stats_cv(current.mean_ns, current.std_dev_ns);
		// NaN-safe max: `Math.max(NaN, x) === NaN`, so a zero-mean side would
		// silently disable the warning. Treat NaN as 0 — a side with no mean
		// has no measurable noise to warn about.
		const max_cv = Math.max(
			Number.isFinite(baseline_cv) ? baseline_cv : 0,
			Number.isFinite(current_cv) ? current_cv : 0
		);
		const max_outlier_ratio = Math.max(baseline_entry.outlier_ratio, current.outlier_ratio);
		// OR-gate: cleaned cv catches noisy surviving distributions; outlier
		// ratio catches the case where the cleaning ate a lot of variance
		// before cv was computed (so cv looks tight but a third of the
		// iterations were tails).
		const noise_warning =
			max_cv >= noise_warning_cv_threshold ||
			max_outlier_ratio >= noise_warning_outlier_ratio_threshold;

		const task_comparison: BenchmarkBaselineTaskComparison = {
			name: current.name,
			baseline: baseline_entry,
			current,
			comparison,
			methodology_changed: is_methodology_changed,
			noise_warning,
			max_cv,
			max_outlier_ratio
		};

		// Methodology-changed tasks are routed to their own bucket and excluded
		// from `comparisons` — a difference may come from the budget (less warmup,
		// for example) and not from the code, and we don't want aggregate consumers
		// of `comparisons` accidentally folding in misleading numbers.
		if (is_methodology_changed) {
			methodology_changed.push(task_comparison);
			continue;
		}

		comparisons.push(task_comparison);

		// Categorize based on comparison result
		// Note: comparison.faster is 'a' (baseline) or 'b' (current)
		// significant implies percent_difference >= min_pct, which implies effect_magnitude !== 'negligible'
		if (comparison.significant) {
			if (comparison.faster === 'a') {
				// Baseline was faster = potential regression
				// Only count as regression if it reaches the threshold
				if (comparison.speedup_ratio >= regression_threshold) {
					regressions.push(task_comparison);
				} else {
					unchanged.push(task_comparison);
				}
			} else if (comparison.faster === 'b') {
				// Current is faster = improvement
				improvements.push(task_comparison);
			} else {
				unchanged.push(task_comparison);
			}
		} else {
			unchanged.push(task_comparison);
		}
	}

	// Find removed tasks
	for (const baseline_entry of baseline.entries) {
		if (!current_map.has(baseline_entry.name)) {
			removed_tasks.push(baseline_entry.name);
		}
	}

	// Sort regressions and improvements by percentage difference (largest first)
	const sort_by_percent_difference = (
		a: BenchmarkBaselineTaskComparison,
		b: BenchmarkBaselineTaskComparison
	) => b.comparison.percent_difference - a.comparison.percent_difference;

	regressions.sort(sort_by_percent_difference);
	improvements.sort(sort_by_percent_difference);
	// Methodology-changed rows have an unreliable `comparison`, so sorting by
	// effect would be misleading. Sort by name for stable, diffable output —
	// use code unit comparison rather than `localeCompare` so order is
	// locale-independent across developer machines and CI.
	methodology_changed.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

	return {
		baseline_found: true,
		baseline_timestamp: baseline.timestamp,
		baseline_commit: baseline.git_commit,
		baseline_age_days,
		baseline_stale,
		baseline_runtime_version: baseline.runtime_version,
		current_runtime_version,
		runtime_version_changed: baseline.runtime_version !== current_runtime_version,
		baseline_metadata: baseline.metadata ?? null,
		comparisons,
		regressions,
		improvements,
		unchanged,
		methodology_changed,
		new_tasks,
		removed_tasks
	};
};

/**
 * Formats a baseline comparison as human-readable text. Unchanged tasks are listed by name
 * alone, so a `noise_warning` on one doesn't show.
 */
export const benchmark_baseline_format = (result: BenchmarkBaselineComparisonResult): string => {
	if (!result.baseline_found) {
		return 'No baseline found. Save one from these results to compare future runs against it.';
	}

	const lines: Array<string> = [];

	lines.push(`Comparing against baseline from ${result.baseline_timestamp}`);
	if (result.baseline_commit) {
		lines.push(`Baseline commit: ${result.baseline_commit.slice(0, 8)}`);
	}
	if (result.baseline_age_days !== null) {
		const age_str =
			result.baseline_age_days < 1
				? 'less than a day'
				: result.baseline_age_days < 2
					? '1 day'
					: `${Math.floor(result.baseline_age_days)} days`;
		lines.push(`Baseline age: ${age_str}${result.baseline_stale ? ' (STALE)' : ''}`);
	}
	if (result.runtime_version_changed && result.baseline_runtime_version) {
		lines.push(
			`Baseline runtime: ${result.baseline_runtime_version} → ${result.current_runtime_version} (CHANGED)`
		);
	}
	lines.push('');

	// Suffix appended to a per-task line when its measurement was noisy
	// enough that the Welch significance call should be read with skepticism.
	// Shows both signals (cv and outlier ratio) so the reader can judge
	// which one tripped — they answer different questions about noise.
	const noise_suffix = (r: BenchmarkBaselineTaskComparison): string =>
		r.noise_warning
			? ` ⚠ noisy (cv=${(r.max_cv * 100).toFixed(1)}%, outliers=${(
					r.max_outlier_ratio * 100
				).toFixed(1)}%)`
			: '';

	if (result.regressions.length > 0) {
		lines.push(`Regressions (${result.regressions.length}):`);
		for (const r of result.regressions) {
			const ratio = r.comparison.speedup_ratio.toFixed(2);
			const pct = (r.comparison.percent_difference * 100).toFixed(1);
			const p = r.comparison.p_value.toFixed(3);
			lines.push(
				`  ${r.name}: ${ratio}x slower (${pct}%, p=${p}, ${
					r.comparison.effect_magnitude
				})${noise_suffix(r)}`
			);
		}
		lines.push('');
	}

	if (result.improvements.length > 0) {
		lines.push(`Improvements (${result.improvements.length}):`);
		for (const r of result.improvements) {
			const ratio = r.comparison.speedup_ratio.toFixed(2);
			const pct = (r.comparison.percent_difference * 100).toFixed(1);
			const p = r.comparison.p_value.toFixed(3);
			lines.push(
				`  ${r.name}: ${ratio}x faster (${pct}%, p=${p}, ${
					r.comparison.effect_magnitude
				})${noise_suffix(r)}`
			);
		}
		lines.push('');
	}

	if (result.methodology_changed.length > 0) {
		lines.push(`Methodology changed (${result.methodology_changed.length}):`);
		for (const r of result.methodology_changed) {
			const diff = benchmark_budget_diff(r.baseline.budget, r.current.budget);
			const diff_str = diff.map((d) => `${d.field} ${d.baseline} → ${d.current}`).join(', ');
			lines.push(`  ${r.name}: ${diff_str}`);
		}
		lines.push('  (not compared: the budget changed; re-save the baseline to compare future runs)');
		lines.push('');
	}

	if (result.unchanged.length > 0) {
		lines.push(`Unchanged (${result.unchanged.length}):`);
		for (const r of result.unchanged) {
			lines.push(`  ${r.name}`);
		}
		lines.push('');
	}

	if (result.new_tasks.length > 0) {
		lines.push(`New tasks (${result.new_tasks.length}): ${result.new_tasks.join(', ')}`);
	}

	if (result.removed_tasks.length > 0) {
		lines.push(
			`Removed tasks (${result.removed_tasks.length}): ${result.removed_tasks.join(', ')}`
		);
	}

	// Summary line. `total` is the count of cross-baseline tasks across all
	// four buckets — `comparisons` no longer includes methodology_changed.
	const total =
		result.regressions.length +
		result.improvements.length +
		result.unchanged.length +
		result.methodology_changed.length;
	const summary_parts: Array<string> = [];
	if (result.regressions.length > 0) summary_parts.push(`${result.regressions.length} regressions`);
	if (result.improvements.length > 0)
		summary_parts.push(`${result.improvements.length} improvements`);
	if (result.methodology_changed.length > 0)
		summary_parts.push(`${result.methodology_changed.length} methodology changed`);
	if (result.unchanged.length > 0) summary_parts.push(`${result.unchanged.length} unchanged`);

	lines.push('');
	// Guard against the empty-bucket case (e.g. every task new or removed) so
	// we don't print "Summary:  (0 total)" with a double space.
	const summary_text = summary_parts.length > 0 ? summary_parts.join(', ') : 'no comparable tasks';
	lines.push(`Summary: ${summary_text} (${total} total)`);

	return lines.join('\n');
};

/**
 * Formats a baseline comparison as JSON. `regressions` and `improvements` hold objects with
 * their figures, `unchanged` holds names alone, and `methodology_changed` holds each name with
 * a `budget_diff`. An infinite `effect_size`, from two sides that didn't vary at all, becomes
 * null.
 *
 * @param options.pretty - whether to indent, with tabs. Defaults to false, where
 *   `benchmark_format_json` defaults to true.
 */
export const benchmark_baseline_format_json = (
	result: BenchmarkBaselineComparisonResult,
	options: { pretty?: boolean } = {}
): string => {
	const output = {
		baseline_found: result.baseline_found,
		baseline_timestamp: result.baseline_timestamp,
		baseline_commit: result.baseline_commit,
		baseline_age_days: result.baseline_age_days,
		baseline_stale: result.baseline_stale,
		baseline_runtime_version: result.baseline_runtime_version,
		current_runtime_version: result.current_runtime_version,
		runtime_version_changed: result.runtime_version_changed,
		baseline_metadata: result.baseline_metadata,
		summary: {
			total:
				result.regressions.length +
				result.improvements.length +
				result.unchanged.length +
				result.methodology_changed.length,
			regressions: result.regressions.length,
			improvements: result.improvements.length,
			unchanged: result.unchanged.length,
			methodology_changed: result.methodology_changed.length,
			// Cross-bucket count so a CI pipeline can decide whether to flag a
			// run as needing rerun-on-quieter-hardware without iterating every
			// bucket. Excludes methodology_changed rows by design — they get
			// their own flag and a separate workflow.
			noise_warnings:
				result.regressions.filter((r) => r.noise_warning).length +
				result.improvements.filter((r) => r.noise_warning).length +
				result.unchanged.filter((r) => r.noise_warning).length,
			new_tasks: result.new_tasks.length,
			removed_tasks: result.removed_tasks.length
		},
		regressions: result.regressions.map((r) => ({
			name: r.name,
			speedup_ratio: r.comparison.speedup_ratio,
			percent_difference: r.comparison.percent_difference,
			effect_size: r.comparison.effect_size,
			effect_magnitude: r.comparison.effect_magnitude,
			p_value: r.comparison.p_value,
			baseline_mean_ns: r.baseline.mean_ns,
			current_mean_ns: r.current.mean_ns,
			noise_warning: r.noise_warning,
			max_cv: r.max_cv,
			max_outlier_ratio: r.max_outlier_ratio
		})),
		improvements: result.improvements.map((r) => ({
			name: r.name,
			speedup_ratio: r.comparison.speedup_ratio,
			percent_difference: r.comparison.percent_difference,
			effect_size: r.comparison.effect_size,
			effect_magnitude: r.comparison.effect_magnitude,
			p_value: r.comparison.p_value,
			baseline_mean_ns: r.baseline.mean_ns,
			current_mean_ns: r.current.mean_ns,
			noise_warning: r.noise_warning,
			max_cv: r.max_cv,
			max_outlier_ratio: r.max_outlier_ratio
		})),
		unchanged: result.unchanged.map((r) => r.name),
		methodology_changed: result.methodology_changed.map((r) => ({
			name: r.name,
			budget_diff: benchmark_budget_diff(r.baseline.budget, r.current.budget)
		})),
		new_tasks: result.new_tasks,
		removed_tasks: result.removed_tasks
	};

	return options.pretty ? JSON.stringify(output, null, '\t') : JSON.stringify(output);
};
