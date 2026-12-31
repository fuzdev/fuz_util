import type { BenchmarkResult, BenchmarkGroup } from './benchmark_types.ts';
import { time_unit_detect_best, time_format, TIME_UNIT_DISPLAY } from './time.ts';
import { string_display_width, pad_width } from './string.ts';
import { format_number } from './maths.ts';

/**
 * A cell of the "vs" column, from two `BenchmarkStats.ops_per_second`. That is 0 for a task
 * with no valid timings, which leaves no ratio to show.
 */
const format_vs_cell = (ops_per_second: number, baseline_ops: number): string => {
	const has_ratio =
		ops_per_second > 0 &&
		baseline_ops > 0 &&
		Number.isFinite(ops_per_second) &&
		Number.isFinite(baseline_ops);
	if (!has_ratio) return '-';
	const ratio = baseline_ops / ops_per_second;
	return ratio === 1.0 ? 'baseline' : `${ratio.toFixed(2)}x`;
};

/**
 * Formats results as a text table drawn with box characters, one row per result in the order
 * given. All the times are in one unit, chosen to suit the results. With no results it's
 * `(no results)`.
 *
 * The last column is how many times slower each task is than `baseline`, by mean time. A
 * number below 1 means it's faster, and `-` that the task or `baseline` has no valid timings.
 *
 * @param baseline - the name of the task to compare against, by default the fastest
 * @throws Error if there are results but none is named `baseline`
 *
 * @example
 * ```ts
 * console.log(benchmark_format_table(results));
 * // ┌────────────┬──────────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
 * // │ Task Name  │ ops/sec      │ p50 (μs) │ p75 (μs) │ p90 (μs) │ p95 (μs) │ p99 (μs) │ min (μs) │ max (μs) │ vs Best  │
 * // ├────────────┼──────────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
 * // │ slugify v2 │ 1,237,113.40 │     0.81 │     0.83 │     0.99 │     1.09 │     1.18 │     0.78 │     1.20 │ baseline │
 * // │ slugify    │   255,645.50 │     3.95 │     4.05 │     4.50 │     4.80 │     5.04 │     3.70 │     5.10 │    4.84x │
 * // └────────────┴──────────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
 * ```
 */
export const benchmark_format_table = (
	results: Array<BenchmarkResult>,
	baseline?: string
): string => {
	if (results.length === 0) return '(no results)';

	// Detect best unit for all results
	const mean_times = results.map((r) => r.stats.mean_ns);
	const unit = time_unit_detect_best(mean_times);
	const unit_str = TIME_UNIT_DISPLAY[unit];

	// Find baseline for relative comparison
	let baseline_ops: number;
	let vs_column_header: string;

	if (baseline !== undefined) {
		const baseline_result = results.find((r) => r.name === baseline);
		if (!baseline_result) {
			const available = results.map((r) => r.name).join(', ');
			throw new Error(
				`Baseline task "${baseline}" not found in results. Available tasks: ${available}`
			);
		}
		baseline_ops = baseline_result.stats.ops_per_second;
		vs_column_header = `vs ${baseline}`;
	} else {
		baseline_ops = Math.max(...results.map((r) => r.stats.ops_per_second));
		vs_column_header = 'vs Best';
	}

	const rows: Array<Array<string>> = [];

	// Header with unit
	rows.push([
		'Task Name',
		'ops/sec',
		`p50 (${unit_str})`,
		`p75 (${unit_str})`,
		`p90 (${unit_str})`,
		`p95 (${unit_str})`,
		`p99 (${unit_str})`,
		`min (${unit_str})`,
		`max (${unit_str})`,
		vs_column_header
	]);

	// Data rows - all use same unit
	results.forEach((r) => {
		const ops_sec = benchmark_format_number(r.stats.ops_per_second, 2);
		const p50 = time_format(r.stats.p50_ns, unit, 2).replace(unit_str, '').trim();
		const p75 = time_format(r.stats.p75_ns, unit, 2).replace(unit_str, '').trim();
		const p90 = time_format(r.stats.p90_ns, unit, 2).replace(unit_str, '').trim();
		const p95 = time_format(r.stats.p95_ns, unit, 2).replace(unit_str, '').trim();
		const p99 = time_format(r.stats.p99_ns, unit, 2).replace(unit_str, '').trim();
		const min = time_format(r.stats.min_ns, unit, 2).replace(unit_str, '').trim();
		const max = time_format(r.stats.max_ns, unit, 2).replace(unit_str, '').trim();

		// Calculate relative performance
		const vs_baseline = format_vs_cell(r.stats.ops_per_second, baseline_ops);

		rows.push([r.name, ops_sec, p50, p75, p90, p95, p99, min, max, vs_baseline]);
	});

	// Calculate column widths (using display width for proper emoji handling)
	const widths = rows[0]!.map((_, col_i) => {
		return Math.max(...rows.map((row) => string_display_width(row[col_i]!)));
	});

	// Build table
	const lines: Array<string> = [];

	// Top border
	lines.push('┌' + widths.map((w) => '─'.repeat(w + 2)).join('┬') + '┐');

	// Header
	const header = rows[0]!.map((cell, i) => ' ' + pad_width(cell, widths[i]!) + ' ').join('│');
	lines.push('│' + header + '│');

	// Header separator
	lines.push('├' + widths.map((w) => '─'.repeat(w + 2)).join('┼') + '┤');

	// Data rows
	for (let i = 1; i < rows.length; i++) {
		const row = rows[i]!.map((cell, col_i) => {
			const width = widths[col_i]!;
			// Left-align task name, right-align numbers
			if (col_i === 0) {
				return ' ' + pad_width(cell, width, 'left') + ' ';
			} else {
				return ' ' + pad_width(cell, width, 'right') + ' ';
			}
		}).join('│');
		lines.push('│' + row + '│');
	}

	// Bottom border
	lines.push('└' + widths.map((w) => '─'.repeat(w + 2)).join('┴') + '┘');

	return lines.join('\n');
};

/**
 * Escapes each `|`, which would end the cell. Backslashes right before one are doubled, or
 * the last of them would undo the escape.
 */
const escape_markdown_cell = (text: string): string => text.replace(/(\\*)\|/g, '$1$1\\|');

/**
 * Formats results as a Markdown table, with the same columns and `baseline` as
 * `benchmark_format_table`. A `|` in a task's name is escaped.
 *
 * @throws Error if there are results but none is named `baseline`
 */
export const benchmark_format_markdown = (
	results: Array<BenchmarkResult>,
	baseline?: string
): string => {
	if (results.length === 0) return '(no results)';

	// Detect best unit for all results
	const mean_times = results.map((r) => r.stats.mean_ns);
	const unit = time_unit_detect_best(mean_times);
	const unit_str = TIME_UNIT_DISPLAY[unit];

	// Find baseline for relative comparison
	let baseline_ops: number;
	let vs_column_header: string;

	if (baseline !== undefined) {
		const baseline_result = results.find((r) => r.name === baseline);
		if (!baseline_result) {
			const available = results.map((r) => r.name).join(', ');
			throw new Error(
				`Baseline task "${baseline}" not found in results. Available tasks: ${available}`
			);
		}
		baseline_ops = baseline_result.stats.ops_per_second;
		vs_column_header = `vs ${escape_markdown_cell(baseline)}`;
	} else {
		baseline_ops = Math.max(...results.map((r) => r.stats.ops_per_second));
		vs_column_header = 'vs Best';
	}

	const rows: Array<Array<string>> = [];

	// Header with unit
	rows.push([
		'Task Name',
		'ops/sec',
		`p50 (${unit_str})`,
		`p75 (${unit_str})`,
		`p90 (${unit_str})`,
		`p95 (${unit_str})`,
		`p99 (${unit_str})`,
		`min (${unit_str})`,
		`max (${unit_str})`,
		vs_column_header
	]);

	// Data rows - all use same unit
	results.forEach((r) => {
		const ops_sec = benchmark_format_number(r.stats.ops_per_second, 2);
		const p50 = time_format(r.stats.p50_ns, unit, 2).replace(unit_str, '').trim();
		const p75 = time_format(r.stats.p75_ns, unit, 2).replace(unit_str, '').trim();
		const p90 = time_format(r.stats.p90_ns, unit, 2).replace(unit_str, '').trim();
		const p95 = time_format(r.stats.p95_ns, unit, 2).replace(unit_str, '').trim();
		const p99 = time_format(r.stats.p99_ns, unit, 2).replace(unit_str, '').trim();
		const min = time_format(r.stats.min_ns, unit, 2).replace(unit_str, '').trim();
		const max = time_format(r.stats.max_ns, unit, 2).replace(unit_str, '').trim();

		// Calculate relative performance
		const vs_baseline = format_vs_cell(r.stats.ops_per_second, baseline_ops);

		rows.push([
			escape_markdown_cell(r.name),
			ops_sec,
			p50,
			p75,
			p90,
			p95,
			p99,
			min,
			max,
			vs_baseline
		]);
	});

	// Calculate column widths
	const widths = rows[0]!.map((_, col_i) => {
		return Math.max(...rows.map((row) => row[col_i]!.length));
	});

	// Build table
	const lines: Array<string> = [];

	// Header
	const header = rows[0]!.map((cell, i) => cell.padEnd(widths[i]!)).join(' | ');
	lines.push('| ' + header + ' |');

	// Separator
	const separator = widths.map((w) => '-'.repeat(w)).join(' | ');
	lines.push('| ' + separator + ' |');

	// Data rows
	for (let i = 1; i < rows.length; i++) {
		const row = rows[i]!.map((cell, col_i) => {
			const width = widths[col_i]!;
			// Right-align numbers, left-align names
			if (col_i === 0) {
				return cell.padEnd(width);
			} else {
				return cell.padStart(width);
			}
		}).join(' | ');
		lines.push('| ' + row + ' |');
	}

	return lines.join('\n');
};

/**
 * Formats results as a Markdown table per group, each under a `###` heading.
 * `BenchmarkFormatTableOptions.groups` says which results go where. Each table chooses its
 * own time unit and fastest task.
 */
export const benchmark_format_markdown_grouped = (
	results: Array<BenchmarkResult>,
	groups: Array<BenchmarkGroup>
): string => {
	if (results.length === 0) return '(no results)';

	const sections: Array<string> = [];

	for (const group of groups) {
		const group_results = results.filter(group.filter);
		if (group_results.length === 0) continue;

		// Header and table are pushed without trailing newlines; the final
		// `'\n\n'` join inserts exactly one blank line between every adjacent pair.
		const header = group.description
			? `### ${group.name}\n\n${group.description}`
			: `### ${group.name}`;
		sections.push(header);
		sections.push(benchmark_format_markdown(group_results, group.baseline));
	}

	// Handle ungrouped results (those that don't match any group)
	const grouped_names = new Set(groups.flatMap((g) => results.filter(g.filter).map((r) => r.name)));
	const ungrouped = results.filter((r) => !grouped_names.has(r.name));

	if (ungrouped.length > 0) {
		sections.push('### Other');
		sections.push(benchmark_format_markdown(ungrouped));
	}

	return sections.join('\n\n');
};

export interface BenchmarkFormatJsonOptions {
	/**
	 * Whether to indent, with two spaces.
	 * @default true
	 */
	pretty?: boolean;
	/**
	 * Whether to include `timings_ns`, which has a number for every measured iteration.
	 * @default false
	 */
	include_timings?: boolean;
}

/**
 * Formats results as a JSON array of flat objects, with the fields of `BenchmarkStats` beside
 * the result's own. `outliers` is a count in place of `outliers_ns`, `budget` is left out,
 * and a NaN statistic becomes null.
 */
export const benchmark_format_json = (
	results: Array<BenchmarkResult>,
	options?: BenchmarkFormatJsonOptions
): string => {
	const pretty = options?.pretty ?? true;
	const include_timings = options?.include_timings ?? false;
	// Flatten stats into result object for easier consumption
	const flattened = results.map((r) => ({
		name: r.name,
		iterations: r.iterations,
		total_time_ms: r.total_time_ms,
		ops_per_second: r.stats.ops_per_second,
		mean_ns: r.stats.mean_ns,
		p50_ns: r.stats.p50_ns,
		std_dev_ns: r.stats.std_dev_ns,
		min_ns: r.stats.min_ns,
		max_ns: r.stats.max_ns,
		p75_ns: r.stats.p75_ns,
		p90_ns: r.stats.p90_ns,
		p95_ns: r.stats.p95_ns,
		p99_ns: r.stats.p99_ns,
		cv: r.stats.cv,
		confidence_interval_ns: r.stats.confidence_interval_ns,
		outliers: r.stats.outliers_ns.length,
		outlier_ratio: r.stats.outlier_ratio,
		sample_size: r.stats.sample_size,
		raw_sample_size: r.stats.raw_sample_size,
		failed_iterations: r.stats.failed_iterations,
		...(include_timings ? { timings_ns: r.timings_ns } : {})
	}));

	return pretty ? JSON.stringify(flattened, null, 2) : JSON.stringify(flattened);
};

/**
 * Formats results as a text table per group, each under a `📦` heading.
 * `BenchmarkFormatTableOptions.groups` says which results go where. Each table chooses its
 * own time unit and fastest task.
 */
export const benchmark_format_table_grouped = (
	results: Array<BenchmarkResult>,
	groups: Array<BenchmarkGroup>
): string => {
	if (results.length === 0) return '(no results)';

	const sections: Array<string> = [];

	for (const group of groups) {
		const group_results = results.filter(group.filter);
		if (group_results.length === 0) continue;

		// Add group header and table
		const header = group.description
			? `\n📦 ${group.name}\n   ${group.description}`
			: `\n📦 ${group.name}`;
		sections.push(header);
		sections.push(benchmark_format_table(group_results, group.baseline));
	}

	// Handle ungrouped results (those that don't match any group)
	const grouped_names = new Set(groups.flatMap((g) => results.filter(g.filter).map((r) => r.name)));
	const ungrouped = results.filter((r) => !grouped_names.has(r.name));

	if (ungrouped.length > 0) {
		sections.push('\n📦 Other');
		sections.push(benchmark_format_table(ungrouped));
	}

	return sections.join('\n');
};

/** `format_number` from `maths.ts`: thousands separators, and 2 decimals by default. */
export const benchmark_format_number = format_number;
