/**
 * Statistics for benchmark timings: `BenchmarkStats` summarizes one task's, and
 * `benchmark_stats_compare` tests whether two tasks differ. The general functions they
 * build on are in `stats.ts`.
 *
 * @module
 */

import { TIME_NS_PER_SEC, time_format_adaptive } from './time.ts';
import {
	stats_mean,
	stats_median,
	stats_std_dev_sample,
	stats_percentile,
	stats_cv,
	stats_min_max,
	stats_confidence_interval,
	stats_outliers_mad,
	stats_welch_t_test,
	stats_t_distribution_p_value
} from './stats.ts';

/**
 * What `benchmark_stats_compare` needs to know of each side: a `BenchmarkStats`, or figures
 * stored from one. `confidence_interval_ns` only decides `BenchmarkComparison.ci_overlap`.
 */
export interface BenchmarkStatsComparable {
	mean_ns: number;
	std_dev_ns: number;
	sample_size: number;
	confidence_interval_ns: [number, number];
}

export type EffectMagnitude = 'negligible' | 'small' | 'medium' | 'large';

export interface BenchmarkComparison {
	/**
	 * The side with the lower mean, or `'equal'` when the means differ by less than
	 * `BenchmarkCompareOptions.min_percent_difference`. It can name a side when the
	 * difference isn't `significant`, so check that too.
	 */
	faster: 'a' | 'b' | 'equal';
	/**
	 * The slower mean divided by the faster one, so 1.5 means 1.5x faster. It can be above 1
	 * when `faster` is `'equal'`.
	 */
	speedup_ratio: number;
	/**
	 * Whether `p_value` is below `BenchmarkCompareOptions.alpha` and `percent_difference` is
	 * at least `BenchmarkCompareOptions.min_percent_difference`.
	 */
	significant: boolean;
	/**
	 * The two-tailed p-value of Welch's t-test on the two means: the lower, the stronger the
	 * evidence that they differ. NaN when either side has a single sample. Otherwise, when
	 * neither side's samples vary, it's 1 for equal means and 0 for different ones.
	 */
	p_value: number;
	/** `speedup_ratio - 1`, a fraction and not a percentage: 0.05 is 5%. */
	percent_difference: number;
	/**
	 * Cohen's d without a sign, the size of the difference between the means in pooled
	 * standard deviations. It's here to be read, and decides none of the other fields.
	 * `Infinity` when the means differ and neither side's samples vary.
	 */
	effect_size: number;
	/**
	 * The size of `percent_difference` in multiples of
	 * `BenchmarkCompareOptions.min_percent_difference`: `'negligible'` below 1, `'small'`
	 * below 3, `'medium'` below 5, and `'large'` from there. By default those steps are 10%,
	 * 30%, and 50%.
	 */
	effect_magnitude: EffectMagnitude;
	/**
	 * Whether the 95% confidence intervals of the two means overlap, for showing them side by
	 * side. Don't read significance from it: means whose intervals overlap can still differ
	 * significantly. False when either side has a single sample, and true when either has none.
	 */
	ci_overlap: boolean;
	/** A sentence that sums up the comparison, calling `a` "First" and `b` "Second". */
	recommendation: string;
}

export interface BenchmarkCompareOptions {
	/**
	 * The p-value below which a difference is statistically significant.
	 * @default 0.05
	 */
	alpha?: number;
	/**
	 * The smallest difference between the means that counts, as a fraction of the faster
	 * mean: 0.1 is 10%. Below it `faster` is `'equal'` and `significant` is false, and
	 * `effect_magnitude` is measured in multiples of it.
	 *
	 * It's needed because with many samples the t-test finds very small
	 * differences significant, including ones caused by the system, such as thermal
	 * throttling.
	 * @default 0.1
	 */
	min_percent_difference?: number;
}

/**
 * Statistics of one task's timings, in nanoseconds.
 *
 * Invalid timings are dropped first (`failed_iterations`). Then `stats_outliers_mad` finds
 * the outliers, and each statistic either leaves them out or not:
 *
 * - `mean_ns` leaves them out, so that a garbage collection pause doesn't distort the
 *   comparison in `benchmark_stats_compare`. So do the statistics that go with the mean:
 *   `std_dev_ns`, `cv`, `confidence_interval_ns`, and `ops_per_second`.
 * - `max_ns` and the percentiles include them, because a slow iteration is latency that
 *   really happened.
 * - `min_ns` leaves them out, because an iteration far faster than the rest is more likely
 *   a bad measurement than a fast run.
 *
 * When no timing is valid, the times, `cv`, and the interval are NaN, and `ops_per_second`
 * is 0.
 */
export class BenchmarkStats {
	/** The mean, without outliers. */
	readonly mean_ns: number;
	/** The median, outliers included. */
	readonly p50_ns: number;
	/** The sample standard deviation, without outliers. 0 when `sample_size` is 1. */
	readonly std_dev_ns: number;
	/** The fastest timing that isn't an outlier. */
	readonly min_ns: number;
	/** The slowest valid timing, outliers included. */
	readonly max_ns: number;
	/** The 75th percentile, outliers included. */
	readonly p75_ns: number;
	/** The 90th percentile, outliers included. */
	readonly p90_ns: number;
	/** The 95th percentile, outliers included. */
	readonly p95_ns: number;
	/** The 99th percentile, outliers included. */
	readonly p99_ns: number;
	/** The coefficient of variation, `std_dev_ns / mean_ns`. */
	readonly cv: number;
	/**
	 * The 95% confidence interval for the mean, as `[lower, upper]`. Both are NaN when
	 * `sample_size` is 1.
	 */
	readonly confidence_interval_ns: [number, number];
	/** The timings found to be outliers, slow and fast. */
	readonly outliers_ns: Array<number>;
	/** The fraction of the valid timings that are outliers. */
	readonly outlier_ratio: number;
	/** How many timings are left without the invalid ones and the outliers. */
	readonly sample_size: number;
	/** How many timings were passed in, the invalid ones and the outliers included. */
	readonly raw_sample_size: number;
	/** How many calls fit in a second at `mean_ns` each. */
	readonly ops_per_second: number;
	/**
	 * How many timings were dropped as invalid: NaN, infinite, zero, or negative. A coarse
	 * timer, such as a browser's, can read zero for a fast function.
	 */
	readonly failed_iterations: number;

	constructor(timings_ns: Array<number>) {
		// Filter out invalid values (NaN, Infinity, zero, negative)
		const valid_timings: Array<number> = [];
		let failed_count = 0;

		for (const t of timings_ns) {
			if (isFinite(t) && t > 0) {
				valid_timings.push(t);
			} else {
				failed_count++;
			}
		}

		this.failed_iterations = failed_count;
		this.raw_sample_size = timings_ns.length;

		// If no valid timings, return empty stats
		if (valid_timings.length === 0) {
			this.mean_ns = NaN;
			this.p50_ns = NaN;
			this.std_dev_ns = NaN;
			this.min_ns = NaN;
			this.max_ns = NaN;
			this.p75_ns = NaN;
			this.p90_ns = NaN;
			this.p95_ns = NaN;
			this.p99_ns = NaN;
			this.cv = NaN;
			this.confidence_interval_ns = [NaN, NaN];
			this.outliers_ns = [];
			this.outlier_ratio = 0;
			this.sample_size = 0;
			this.ops_per_second = 0;
			return;
		}

		// Which statistics leave the outliers out, and why, is in the class comment.
		const { cleaned, outliers } = stats_outliers_mad(valid_timings);

		this.outliers_ns = outliers;
		this.outlier_ratio = outliers.length / valid_timings.length;
		this.sample_size = cleaned.length;

		// the sample std_dev (Bessel's correction): Welch's t-test in
		// `benchmark_stats_compare` treats `std_dev_ns` as the estimator for the
		// hypothetical population of all possible runs. One sample reports 0,
		// not the estimator's NaN, so a stored baseline still parses: JSON would write
		// NaN as null, which its schema refuses
		this.mean_ns = stats_mean(cleaned);
		this.std_dev_ns = cleaned.length < 2 ? 0 : stats_std_dev_sample(cleaned, this.mean_ns);

		this.min_ns = stats_min_max(cleaned).min;
		this.max_ns = stats_min_max(valid_timings).max;

		// The median is robust to outliers either way. It uses the same timings as the other
		// percentiles, so that they never fall below it.
		this.p50_ns = stats_median(valid_timings);
		this.p75_ns = stats_percentile(valid_timings, 0.75);
		this.p90_ns = stats_percentile(valid_timings, 0.9);
		this.p95_ns = stats_percentile(valid_timings, 0.95);
		this.p99_ns = stats_percentile(valid_timings, 0.99);

		this.cv = stats_cv(this.mean_ns, this.std_dev_ns);
		this.confidence_interval_ns = stats_confidence_interval(cleaned);

		// Calculate throughput (operations per second)
		this.ops_per_second = this.mean_ns > 0 ? TIME_NS_PER_SEC / this.mean_ns : 0;
	}

	toString(): string {
		return `BenchmarkStats(mean=${time_format_adaptive(
			this.mean_ns
		)}, ops/sec=${this.ops_per_second.toFixed(2)}, cv=${(this.cv * 100).toFixed(1)}%, samples=${
			this.sample_size
		})`;
	}
}

/**
 * Compares the mean times of two benchmarks, testing the difference with Welch's t-test.
 *
 * When either side has no samples nothing is compared: `faster` is `'equal'`, `p_value` is
 * 1, and `recommendation` says that the data is insufficient.
 *
 * @example
 * ```ts
 * const comparison = benchmark_stats_compare(result_a.stats, result_b.stats);
 * if (comparison.significant) {
 *   console.log(`${comparison.faster} is ${comparison.speedup_ratio.toFixed(2)}x faster`);
 * }
 * ```
 */
export const benchmark_stats_compare = (
	a: BenchmarkStatsComparable,
	b: BenchmarkStatsComparable,
	options?: BenchmarkCompareOptions
): BenchmarkComparison => {
	const alpha = options?.alpha ?? 0.05;
	const min_pct = options?.min_percent_difference ?? 0.1;

	// Handle edge cases
	if (a.sample_size === 0 || b.sample_size === 0) {
		return {
			faster: 'equal',
			speedup_ratio: 1,
			significant: false,
			p_value: 1,
			percent_difference: 0,
			effect_size: 0,
			effect_magnitude: 'negligible',
			ci_overlap: true,
			recommendation: 'Insufficient data for comparison'
		};
	}

	// Calculate speedup ratio (lower time = faster, so compare by time not ops/sec)
	const speedup_ratio = a.mean_ns < b.mean_ns ? b.mean_ns / a.mean_ns : a.mean_ns / b.mean_ns;
	const faster: 'a' | 'b' | 'equal' =
		a.mean_ns < b.mean_ns ? 'a' : a.mean_ns > b.mean_ns ? 'b' : 'equal';

	// Percentage difference relative to the faster mean (always >= 0)
	const percent_difference = speedup_ratio - 1;

	// Welch's t-test (handles unequal variances)
	// Special case: if both have zero variance, t-test is undefined
	let p_value: number;
	if (a.sample_size < 2 || b.sample_size < 2) {
		// one sample has no variance estimate, so the Welch df is undefined
		p_value = NaN;
	} else if (a.std_dev_ns === 0 && b.std_dev_ns === 0) {
		// Without variance to weigh it against, take any difference as certain (p=0)
		p_value = a.mean_ns === b.mean_ns ? 1 : 0;
	} else {
		const { t_statistic, degrees_of_freedom } = stats_welch_t_test(
			a.mean_ns,
			a.std_dev_ns,
			a.sample_size,
			b.mean_ns,
			b.std_dev_ns,
			b.sample_size
		);
		// two-tailed p-value of Student's t at the Welch df
		p_value = stats_t_distribution_p_value(Math.abs(t_statistic), degrees_of_freedom);
	}

	// Cohen's d effect size (informational only — not used for classification)
	const pooled_df = a.sample_size + b.sample_size - 2;
	const pooled_std_dev =
		pooled_df === 0
			? 0
			: Math.sqrt(
					((a.sample_size - 1) * a.std_dev_ns ** 2 + (b.sample_size - 1) * b.std_dev_ns ** 2) /
						pooled_df
				);
	let effect_size: number;
	if (pooled_std_dev === 0) {
		effect_size = a.mean_ns === b.mean_ns ? 0 : Infinity;
	} else {
		effect_size = Math.abs(a.mean_ns - b.mean_ns) / pooled_std_dev;
	}

	// Effect magnitude based on percentage difference, not Cohen's d.
	// Cohen's d thresholds (0.2/0.5/0.8) are calibrated for social science, not benchmarking.
	// Within-run variance is tight, so even small system noise (thermal throttle, OS scheduler)
	// produces large Cohen's d. Percentage thresholds directly answer "is this difference
	// meaningful in practice?" Thresholds scale with min_percent_difference so users can
	// tune one knob for their system's noise floor.
	let effect_magnitude: EffectMagnitude;
	if (percent_difference < min_pct) {
		effect_magnitude = 'negligible';
	} else if (percent_difference < min_pct * 3) {
		effect_magnitude = 'small';
	} else if (percent_difference < min_pct * 5) {
		effect_magnitude = 'medium';
	} else {
		effect_magnitude = 'large';
	}

	// Check confidence interval overlap
	const ci_overlap =
		a.confidence_interval_ns[0] <= b.confidence_interval_ns[1] &&
		b.confidence_interval_ns[0] <= a.confidence_interval_ns[1];

	// Significance requires both statistical significance (p < alpha)
	// AND practical significance (percent_difference >= min_pct).
	// With large n, the t-test finds p≈0 for any difference because
	// SE = std_dev/sqrt(n) → 0. Gating on practical significance
	// prevents system noise from being flagged as meaningful.
	const significant = p_value < alpha && percent_difference >= min_pct;

	// Generate recommendation
	let recommendation: string;
	if (percent_difference < min_pct) {
		recommendation = 'No meaningful difference detected';
	} else if (Number.isNaN(p_value)) {
		recommendation = `${(percent_difference * 100).toFixed(
			1
		)}% difference observed but not statistically significant (no p-value: too few samples)`;
	} else if (!significant) {
		recommendation = `${(percent_difference * 100).toFixed(
			1
		)}% difference observed but not statistically significant (p=${p_value.toFixed(3)})`;
	} else {
		recommendation = `${faster === 'a' ? 'First' : 'Second'} is ${speedup_ratio.toFixed(
			2
		)}x faster with ${effect_magnitude} effect size (${(percent_difference * 100).toFixed(
			1
		)}%, p=${p_value.toFixed(3)})`;
	}

	// Adjust 'faster' to 'equal' if effect is negligible
	const adjusted_faster = effect_magnitude === 'negligible' ? 'equal' : faster;

	return {
		faster: adjusted_faster,
		speedup_ratio,
		significant,
		p_value,
		percent_difference,
		effect_size,
		effect_magnitude,
		ci_overlap,
		recommendation
	};
};
