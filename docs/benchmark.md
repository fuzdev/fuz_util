# Benchmark Library

⚠️ AI generated

> performance benchmarking for TypeScript/JS

Comprehensive statistical analysis, percentile tracking, and rich output formatting.

## Quick Start

```ts
import {Benchmark} from '@fuzdev/fuz_util/benchmark.ts';

const bench = new Benchmark({
	duration_ms: 5000, // Run each task for 5 seconds
});

bench
	.add('Array.map', () => {
		[1, 2, 3, 4, 5].map((x) => x * 2);
	})
	.add('for loop', () => {
		const arr = [1, 2, 3, 4, 5];
		const result = [];
		for (let i = 0; i < arr.length; i++) {
			result.push(arr[i]! * 2);
		}
	});

await bench.run();
console.log(bench.table());
```

## Running Benchmarks

### In This Repository

```bash
# Run the full suite (compares against src/benchmarks/baseline.json, once one is saved)
npm run benchmark
npm run benchmark:save           # update the baseline after intentional changes
npm run benchmark:clean          # delete the local baseline (only benchmark:save writes a new one)

# Run individual benchmarks
npm run benchmark:slugify
npm run benchmark:deep_equal
npm run benchmark:deep_equal_comparison
npm run benchmark:random
npm run benchmark:random_quality # statistical tests of the generators' output, no timings
```

On gro's binary, run the suite by path with the grants it needs. Every run needs
`--allow-run=git`, since the script imports gro's spawn module. Only saving starts `git`,
passes it git's environment variables, and writes `src/benchmarks`. The Node gro accepts
the same flags and notes that they confine nothing.

```bash
gro run --allow-run=git src/benchmarks/run.ts
gro run --allow-run=git --allow-write=src/benchmarks '--allow-run-env=GIT_*,XDG_CONFIG_HOME,SUDO_UID' src/benchmarks/run.ts --save
```

### In Your Project

```bash
# Using gro
gro run src/benchmarks/my.benchmark.ts

# Using Node.js directly (with GC control)
node --expose-gc src/benchmarks/my.benchmark.ts
```

Benchmark files use the `.benchmark.ts` naming convention.

## Features

### 🎯 Comprehensive Statistics

- **Mean, median, standard deviation**
- **Percentiles** (median, p75, p90, p95, p99) for tail latency analysis
- **Min/max** times to spot variance
- **Outlier detection** using MAD (Median Absolute Deviation)
- **Confidence intervals** (95%)
- **Coefficient of variation** for consistency measurement

### 📊 Rich Output Formats

#### ASCII Table

```ts
console.log(bench.table());
```

```
┌───────────┬──────────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
│ Task Name │ ops/sec      │ p50 (μs) │ p75 (μs) │ p90 (μs) │ p95 (μs) │ p99 (μs) │ min (μs) │ max (μs) │ vs Best  │
├───────────┼──────────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ Array.map │ 1,265,822.78 │     0.78 │     0.80 │     0.82 │     0.83 │     0.86 │     0.73 │     0.94 │ baseline │
│ for loop  │   256,410.26 │     3.89 │     3.91 │     3.94 │     3.96 │     4.02 │     3.83 │     4.11 │    4.94x │
└───────────┴──────────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
```

#### Grouped Table

```ts
const groups = [
	{name: 'ARRAY OPERATIONS', filter: (r) => r.name.includes('Array')},
	{name: 'LOOPS', filter: (r) => r.name.includes('loop')},
];
console.log(bench.table({groups}));
```

```
📦 ARRAY OPERATIONS
┌───────────┬──────────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
│ Task Name │ ops/sec      │ p50 (ns) │ p75 (ns) │ p90 (ns) │ p95 (ns) │ p99 (ns) │ min (ns) │ max (ns) │ vs Best  │
├───────────┼──────────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ Array.map │ 1,265,822.78 │   780.00 │   800.00 │   820.00 │   830.00 │   860.00 │   730.00 │   940.00 │ baseline │
└───────────┴──────────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘

📦 LOOPS
┌───────────┬────────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
│ Task Name │ ops/sec    │ p50 (μs) │ p75 (μs) │ p90 (μs) │ p95 (μs) │ p99 (μs) │ min (μs) │ max (μs) │ vs Best  │
├───────────┼────────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ for loop  │ 256,410.26 │     3.89 │     3.91 │     3.94 │     3.96 │     4.02 │     3.83 │     4.11 │ baseline │
└───────────┴────────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
```

#### Markdown Export

```ts
console.log(bench.markdown());
```

Perfect for documentation and GitHub.

#### JSON Export

```ts
console.log(bench.json()); // Pretty-printed (default)
console.log(bench.json({pretty: false})); // Compact
console.log(bench.json({include_timings: true})); // Include raw timing data
```

Full statistics in JSON format for programmatic analysis, tracking trends over time,
or integration with other tools.

### 🎨 Automatic Unit Selection

The library automatically chooses the best time unit (ns/μs/ms/s) for readability:

- **Nanoseconds (ns)**: For extremely fast operations (<1μs)
- **Microseconds (μs)**: For fast operations (1μs - 1ms)
- **Milliseconds (ms)**: For slower operations (1ms - 1s)
- **Seconds (s)**: For very slow operations (>1s)

All measurements in a table use the same unit for easy comparison.

## Configuration

```ts
interface BenchmarkConfig {
	/** Target time to run each task (default: 1000ms) */
	duration_ms?: number;

	/** Warmup iterations before measuring (default: 10) */
	warmup_iterations?: number;

	/** Cooldown between tasks (default: 100ms) */
	cooldown_ms?: number;

	/** Minimum iterations (default: 30, or the task's maximum when that is lower) */
	min_iterations?: number;

	/** Maximum iterations (default: 100000) */
	max_iterations?: number;

	/** Custom timer (default: auto-detect) */
	timer?: Timer;

	/** Callback after each iteration. Call abort() to stop early. */
	on_iteration?: (task_name: string, iteration: number, abort: () => void) => void;

	/** Callback after each task completes */
	on_task_complete?: (result: BenchmarkResult, index: number, total: number) => void;
}
```

## Advanced Usage

### Skip and Only

Focus on specific tasks during development by setting `skip` or `only` on
the task object:

```ts
// Skip a task
bench.add({name: 'slow task', fn: () => slow_operation(), skip: true});

// Run only specific tasks (other `only` tasks also run; non-`only` are excluded)
bench.add({name: 'task1', fn: () => fn1(), only: true});
bench.add('task2', () => fn2());
bench.add({name: 'task3', fn: () => fn3(), only: true});
// task1 and task3 run; task2 is excluded
```

`skip` wins over `only` — a task with both is skipped, and its `only` doesn't
exclude the others.

### Per-Task Time-Budget Overrides

The suite-level `duration_ms`, `warmup_iterations`, `min_iterations`, and
`max_iterations` set a single budget for every task. That's fine when tasks
have comparable per-call cost, but breaks when they span orders of magnitude —
e.g. one implementation runs in microseconds and another in seconds. Under a
shared budget the slow task floors out at `min_iterations` samples, which is
not enough for meaningful percentile/CI math, while the fast task collects
plenty.

`BenchmarkTask` accepts the same four fields as per-task overrides. When set,
they override the suite value for that task only; when omitted, the suite
value applies. Validation runs at `add()` against effective values, so
`task.min_iterations > suite.max_iterations` errors at the call site. So does a
suite `min_iterations` above 100,000, the default maximum, unless the suite or the
task raises `max_iterations` or the task lowers `min_iterations`. A default minimum
never errors: with `max_iterations: 10` and no `min_iterations` set, the minimum is 10.

```ts
const bench = new Benchmark({
	duration_ms: 5000,
	min_iterations: 30, // the default — shown explicitly for clarity
});

// Fast task uses the suite budget — passes the 30-sample floor long before
// `duration_ms`.
bench.add('parse/fast', () => parse_fast(corpus));

// Slow task (~14s/op) would normally end at the 30-sample floor,
// but if you want tighter percentiles for this one, raise it further.
bench.add({
	name: 'parse/slow',
	fn: () => parse_slow(corpus),
	min_iterations: 100,
});
```

Use overrides when:

- a slow task needs more samples than the suite-wide `duration_ms` can produce
- a fast task should be capped (e.g. a fixed `max_iterations` for reproducibility)
- one task is intentionally measured under a different budget than its peers

Only `duration_ms`, `warmup_iterations`, `min_iterations`, and `max_iterations`
are overridable. The `timer`, `cooldown_ms`, and callback fields stay
suite-level so cross-task comparisons remain meaningful.

### Caveats

The first items are about per-task overrides, and the rest about comparing with a
baseline and about the statistics:

1. **To give a slow task more samples, raise `min_iterations`.** It sets a
   floor on iterations, where `duration_ms` only sets a time.
2. **`min_iterations` always wins over `duration_ms`.** The suite-wide
   `duration_ms` is a *target*, not a cap. A slow task with
   `min_iterations: 30` on a 14s/op function will run for at least 9 minutes,
   warmup included, however low `duration_ms` is: the loop keeps going until both the iteration floor and the time target are met. Plan wall-clock
   accordingly.
3. **Cross-task percentile comparison stays unreliable** when sample sizes
   differ by orders of magnitude across tasks in the same table. The overrides
   fix per-task percentile validity; they don't make `p99` cells comparable
   across rows with n=30 and n=50000. The `vs Best` column (mean-based) is
   safe to read across rows when `warmup_iterations` is comparable; the
   percentile columns are not.
4. **Baseline comparison detects methodology drift.** Per-task budget fields
   are persisted into the baseline. If you bump `min_iterations` on a task
   between baseline-save and the next run, `benchmark_baseline_compare` routes
   that task into a `methodology_changed` bucket instead of
   regressions/improvements, since a difference may come from the budget and
   not from the code. Re-save the baseline after intentional budget changes, so
   later runs can be compared again. Drift that came with the change is saved
   into the new baseline and won't show. Suite-level
   config (`timer`, `cooldown_ms`, `on_iteration`) is *not* persisted; keep it
   stable across runs in the same baseline lineage. Runtime version *is*
   recorded, and a mismatch adds a header line. Tasks are compared the same
   either way, so a difference may come from the runtime.

   Detection covers five fields: `duration_ms`, `warmup_iterations`,
   `min_iterations`, `max_iterations`, and `async_resolved`. The last one is
   the boolean `benchmark_warmup` *resolved* (not the user's `task.async`
   hint), so a sync/async classification flip between runs — e.g. the hint
   was `undefined` and the function got auto-detected sync, then a later
   run sets `async: true` defensively — surfaces as methodology drift even
   though the user-facing config looks consistent.

   Note: detection compares the *configured* budget, not the *observed*
   `sample_size`. Two runs with identical budgets can still produce different
   `sample_size` values — `duration_ms` is a target, not a cap, so a faster
   machine reaches more iterations in the same window. The Welch math handles
   that variation correctly; methodology-change detection only fires when the
   budget that shaped the loop actually changed.

   **Detection limits — what it can't see:**

   - **Renames defeat baseline join.** Comparison joins baseline entries to
     current results by `name`. Renaming `slugify_v1 → slugify_v2` produces
     one entry in `removed_tasks`, one in `new_tasks`, and no per-task
     comparison even though the function is functionally the same. A
     regression introduced alongside the rename is invisible. Land renames
     and code changes in separate commits/baselines; if you must do both,
     re-save the baseline at the rename and treat the next run as the
     comparison point.
   - **`setup()` that swaps `task.fn` defeats methodology detection.** The
     loop captures `task.fn` *after* `setup()` runs, so setup is allowed to
     mutate it (intentionally — supports patterns like "load config in setup,
     pick a code path based on it"). If baseline and current setups produce
     different `fn` values — e.g. setup reads an env var that changed
     between runs — samples come from different functions and nothing in
     the persisted baseline can detect this. Function identity isn't
     serialized.

5. **`noise_warning` flags rows where measurement noise is high enough
   to undermine the significance call.** For each row in
   `comparisons`/`regressions`/`improvements`/`unchanged`, the comparison
   sets `noise_warning: true` when *either* of two signals trips:
     - `max(baseline.cv, current.cv) >= noise_warning_cv_threshold`
       (default 0.3) — high cv on the post-outlier-removal distribution.
     - `max(baseline.outlier_ratio, current.outlier_ratio) >= noise_warning_outlier_ratio_threshold`
       (default 0.1) — a tenth of the iterations being tail events is
       itself a noise signal, even when the surviving samples cluster
       cleanly. The outlier gate exists because outlier removal deflates
       cv: a benchmark with a wide raw distribution but a few extreme
       tails can show post-cleaning cv ≈ 0 while 30% of its samples were
       discarded as outliers. Without the outlier gate, that row would
       silently pass.

   The Welch math still runs and bucketing is unchanged — the flag just
   tells you "this row is sitting on noisy ground, treat its
   `significant: true` with skepticism." The cv threshold is calibrated
   for general system noise (thermal throttling, background load); lower
   to ~0.15 for sub-microsecond benchmarks, raise for inherently noisy
   workloads. Raise the outlier threshold, to 0.2 for example, for
   allocator-bound or I/O-bound workloads where outliers are expected.

6. **Statistical conventions.** `std_dev_ns` is the *sample* standard
   deviation (`stats_std_dev_sample`, Bessel's correction) — divides by
   n-1, not n. This is what Welch's t-test consumes when inferring from
   the sample to the hypothetical population of all possible runs.
   `confidence_interval_ns` is the matching t-based interval: the
   sample std_dev with the 95% Student's t critical value at n-1
   degrees of freedom (`stats_t_critical_95`), so it is slightly wider
   than a z=1.96 interval at small n.

7. **Run-level metadata is an opt-in passthrough, not part of the
   comparison math.** Pass `metadata` to `benchmark_baseline_create`
   to attach a freeform `Record<string, unknown>` (corpus identity,
   dependency versions, binary sizes, hardware notes) to the baseline
   file. It round-trips through parsing and lands on the comparison
   result as `baseline_metadata`. fuz_util does **not** diff metadata
   between baseline and current — consumers know what their bag means
   and how to display drift. The intended use is bridging gaps that the
   built-in detection can't see: the methodology bucket catches per-task
   budget drift but is blind to "is this the same corpus?" or "did the
   compiler change?" — metadata gives consumers a place to put that
   context without forking the schema. When omitted, the field
   is absent from the file (not `{}`), and `baseline_metadata` is
   `null` on the comparison result.

### Async Hint

Set `async` to skip the detection in warmup:

```ts
bench.add({
	name: 'definitely sync',
	fn: () => compute(data),
	async: false, // Never awaited
});

bench.add({
	name: 'definitely async',
	fn: async () => await fetch(url),
	async: true, // Always await
});
```

Without the hint, async detection happens during warmup automatically.

### Progress Tracking

Monitor long-running benchmark suites:

```ts
const bench = new Benchmark({
	duration_ms: 5000,
	on_task_complete: (result, index, total) => {
		console.log(
			`[${index + 1}/${total}] ${result.name}: ${result.stats.ops_per_second.toFixed(0)} ops/sec`,
		);
	},
});
```

### Setup and Teardown

```ts
bench.add({
	name: 'with setup/teardown',
	setup: () => {
		// Runs once before benchmarking (not timed)
		data = load_test_data();
	},
	fn: () => {
		// The actual benchmark (timed)
		process(data);
	},
	teardown: () => {
		// Runs once after benchmarking (not timed)
		cleanup();
	},
});
```

### Garbage Collection Control

Garbage collection can significantly impact benchmark results. When the GC runs
mid-benchmark, it causes timing spikes that appear as outliers. While the library
automatically removes statistical outliers, controlling GC timing gives you more
consistent and reproducible results.

**Why GC matters:**

- GC pauses can add milliseconds to individual iterations
- Memory-intensive benchmarks may trigger GC more frequently
- Different functions may have different allocation patterns, biasing comparisons

**Enabling manual GC in Node.js:**

```bash
# Run with --expose-gc flag
node --expose-gc your-benchmark.js

# Or through a script that runs Node
NODE_OPTIONS='--expose-gc' npm run my_benchmark
```

**Don't force a full GC on every iteration**, as by calling `gc()` in `on_iteration`.
It looks like a clean start for each iteration, but it can bias the results, as a full GC
before each timed batch of calls was seen to do on Node 24:

- It can clear hidden classes that only objects made during a call used. V8 then discards the
  optimized code built on them, and later iterations pay to compile it again.
- It changes how memory outside the JS heap is reused, like the buffer of a typed array
  that each call creates.

A function that does either can get timings at two levels, so comparing it with one that does
neither may not be fair.

**GC before a task:**

```ts
bench.add({
	name: 'memory-intensive',
	setup: () => {
		// GC before starting measurements
		if (globalThis.gc) globalThis.gc();
		data = prepare_large_dataset();
	},
	fn: () => process(data),
	teardown: () => {
		data = null;
		// GC after to clean up
		if (globalThis.gc) globalThis.gc();
	},
});
```

The warmup runs after `setup`. If the function has already run, raise `warmup_iterations`, so V8 has
the calls to compile again what the collection made it discard.

**Cooldown-based GC (least intrusive):**

```ts
const bench = new Benchmark({
	cooldown_ms: 500, // Give GC time to run between tasks
});
```

The default 100ms cooldown often allows background GC to complete naturally.

**Checking GC availability:**

```ts
if (typeof globalThis.gc === 'function') {
	console.log('Manual GC available');
} else {
	console.warn('Run with --expose-gc for manual GC control');
}
```

### Accessing Raw Results

```ts
await bench.run();

const results = bench.results();
for (const result of results) {
	console.log(result.name);
	console.log(result.stats.mean_ns);
	console.log(result.stats.p99_ns);
	console.log(result.stats.outliers_ns);
	// ... all stats available
}
```

## Statistics Explained

### Percentiles (median, p75, p90, p95, p99)

**What they are:**

- **median**: 50% of operations complete faster than this
- **p75**: 75% of operations complete faster than this
- **p90**: 90% of operations complete faster than this
- **p95**: 95% of operations complete faster than this
- **p99**: 99% of operations complete faster than this

Percentiles are calculated using the **R-7 linear interpolation method** (the default
in R, NumPy, and Excel). This interpolates between adjacent data points for more
accurate estimates, especially important with smaller sample sizes.

The percentiles and `max` are computed over the **raw** valid timings, not the
outlier-cleaned set — see [Outlier Detection](#outlier-detection). Tail
percentiles are themselves robust order statistics; stripping the tail before
measuring it would defeat the purpose, so `p99` reflects real tail events.
(`min` is the exception — it uses the cleaned set, since a timing far below
the rest is more likely a bad measurement than a fast run.)

**Why they matter:**

- median shows typical performance
- p75 shows upper-typical performance
- p90-p99 reveal tail latency (worst-case scenarios)
- Critical for understanding user experience under load

**Example interpretation:**

```
median: 100μs, p99: 500μs
```

Most operations are fast (100μs), but 1% take 5x as long or longer (500μs).
This could indicate GC pauses or cache misses.

### Min/Max

Shows the fastest and slowest single iteration:

- **Min**: Best-case performance (hot path, cached) — over the outlier-cleaned
  set, so a bad measurement is less likely to pass for the best case
- **Max**: Worst-case performance (cold start, GC, cache miss) — over raw timings
- **Range (max/min ratio)**: Indicates consistency

High variance suggests:

- JIT compilation effects
- Garbage collection interference
- CPU throttling or background tasks

### Relative Performance (vs Best)

Compares each task to the fastest:

- **baseline**: The fastest task
- **2.5x**: 2.5 times slower than the baseline
- **-**: The task or the baseline has no valid timings to compare

Makes it easy to spot performance differences at a glance.

### Coefficient of Variation (CV)

Measures relative variability:

- **Low (<5%)**: Very consistent performance
- **Medium (5-15%)**: Normal variability
- **High (>15%)**: Inconsistent, investigate outliers

### Outlier Detection

Uses MAD (Median Absolute Deviation) to detect outliers:

- Still finds the slow outliers when they are 25% to 40% of the timings, where the
  IQR method can miss them
- Keeps GC pauses from skewing the central-tendency estimate
- Reported in stats (count and ratio)

**Important**: outlier detection is automatic and always enabled. High and low
outliers mean different things in timing data, so the `BenchmarkStats` class
treats them asymmetrically:

- **Central-tendency statistics** (`mean_ns`, `std_dev_ns`, `cv`,
  `confidence_interval_ns`, `ops_per_second`) are computed on the
  **MAD-cleaned** data, so a GC pause doesn't distort the mean — this keeps
  the Welch's-t comparison stable.
- **Upper-tail order statistics** (`max_ns`, `p75_ns`–`p99_ns`) are computed on
  the **raw** valid timings. High outliers (GC pauses, slow paths) are real
  latency events, so the tail stays honest.
- **`min_ns`** is computed on the **MAD-cleaned** data. An iteration far
  faster than the rest is more likely a bad measurement (dead-code elimination, a
  skipped iteration, timer quantization) than a fast run, so reporting it as the
  best case could mislead. (`p50_ns` uses raw timings to
  stay paired with the percentile family; being robust, it's unaffected in
  practice.)

`outliers_ns` lists the detected outlier values and `outlier_ratio` reports how
heavy the tail was; `raw_sample_size` (total input, including invalid values)
vs `sample_size` (valid and cleaned) shows the pre/post-clean counts. Access
`BenchmarkResult.timings_ns` for the full raw sample array.

## Standalone Statistics Module

The statistical functions used by the benchmark library are available as a standalone module:

```ts
import {
	stats_mean,
	stats_median,
	stats_std_dev,
	stats_std_dev_sample,
	stats_variance,
	stats_percentile,
	stats_cv,
	stats_min_max,
	stats_spread,
	stats_t_critical_95,
	stats_confidence_interval,
	stats_pairwise_deviation,
	stats_outliers_iqr,
	stats_outliers_mad,
} from '@fuzdev/fuz_util/stats.ts';

// Calculate statistics on any numeric array
const values = [1.2, 1.5, 1.3, 1.4, 1.6, 10.0]; // 10.0 is an outlier

const mean = stats_mean(values); // 2.83
const median = stats_median(values); // 1.45
const {cleaned, outliers} = stats_outliers_mad(values); // removes 10.0
const p95 = stats_percentile(cleaned, 0.95); // 95th percentile
const ci = stats_confidence_interval(cleaned); // t-based 95% CI for the mean
const spread = stats_spread(cleaned); // max / min

// A/A noise: how much repeated measurements of the same thing disagree
const noise = stats_pairwise_deviation([
	[100, 103, 99], // one thing, measured three times
	[250, 248], // another, measured twice
]); // {pairs, median, p95, max}, or null with nothing to pair
```

These are pure functions with zero dependencies, useful for any statistical analysis.

## API Reference

### Benchmark Class

```ts
class Benchmark {
	constructor(config?: BenchmarkConfig);
	add(name: string, fn: () => unknown): this;
	add(task: BenchmarkTask): this;
	remove(name: string): this;
	run(): Promise<Array<BenchmarkResult>>;
	table(options?: BenchmarkFormatTableOptions): string;
	markdown(options?: BenchmarkFormatTableOptions): string;
	json(options?: BenchmarkFormatJsonOptions): string;
	summary(): string;
	results(): Array<BenchmarkResult>;
	results_by_name(): Map<string, BenchmarkResult>;
	get has_results(): boolean;
	reset(): this;
	clear(): this;
}
```

### Types

See [Configuration](#configuration) for `BenchmarkConfig` options.

```ts
interface BenchmarkTask {
	name: string;
	fn: () => unknown | Promise<unknown>;
	setup?: () => void | Promise<void>;
	teardown?: () => void | Promise<void>;
	skip?: boolean; // Skip this task
	only?: boolean; // Run only this task (and other `only` tasks)
	async?: boolean; // Whether to await each call; the first call decides by default
	// Per-task overrides (shadow the suite config when set)
	duration_ms?: number;
	warmup_iterations?: number;
	min_iterations?: number;
	max_iterations?: number;
}

interface BenchmarkResult {
	name: string;
	stats: BenchmarkStats;
	iterations: number;
	total_time_ms: number;
	timings_ns: Array<number>; // Raw timing data
	budget: BenchmarkBudget; // The time budget the task ran with
}
```

**Error handling**: If a benchmark task throws an error during setup, warmup, or
measurement, the error propagates immediately and stops the benchmark run. The
`teardown` function (if defined) still runs to ensure cleanup, and an error it
throws then is dropped in favor of the first.

```ts
try {
	const results = await bench.run();
	// Process successful results
} catch (error) {
	console.error('Benchmark failed:', error.message);
}
```

```ts
interface BenchmarkFormatTableOptions {
	groups?: Array<BenchmarkGroup>;
}

interface BenchmarkGroup {
	name: string;
	description?: string;
	filter: (result: BenchmarkResult) => boolean;
	baseline?: string; // Task the "vs" column compares against, by default the fastest
}
```

### BenchmarkStats Properties

```ts
class BenchmarkStats {
	mean_ns: number;
	p50_ns: number;
	std_dev_ns: number;
	min_ns: number;
	max_ns: number;
	p75_ns: number;
	p90_ns: number;
	p95_ns: number;
	p99_ns: number;
	cv: number; // Coefficient of variation
	confidence_interval_ns: [number, number];
	outliers_ns: Array<number>;
	outlier_ratio: number;
	sample_size: number;
	raw_sample_size: number;
	ops_per_second: number;
	failed_iterations: number;
}

// Compare two benchmarks for statistical significance
function benchmark_stats_compare(
	a: BenchmarkStats,
	b: BenchmarkStats,
	options?: {alpha?: number; min_percent_difference?: number},
): BenchmarkComparison;
```

### Comparing Results

Use `benchmark_stats_compare()` to determine if performance differences are statistically significant:

```ts
import {benchmark_stats_compare} from '@fuzdev/fuz_util/benchmark_stats.ts';

const results = await bench.run();
const [result_a, result_b] = results;

const comparison = benchmark_stats_compare(result_a.stats, result_b.stats);

console.log(comparison.faster); // 'a', 'b', or 'equal'
console.log(comparison.speedup_ratio); // e.g., 1.5 means 1.5x faster
console.log(comparison.significant); // true if p < 0.05 and the means differ by at least 10%
console.log(comparison.p_value); // Welch's t-test p-value
console.log(comparison.effect_size); // Cohen's d
console.log(comparison.effect_magnitude); // 'negligible', 'small', 'medium', 'large'
console.log(comparison.recommendation); // Human-readable interpretation
```

**Use cases:**

- **CI/CD regression detection**: Alert when p < 0.05 and effect is not negligible
- **A/B performance comparison**: Compare two implementations objectively
- **Before/after analysis**: Verify optimizations are real improvements

```ts
interface BenchmarkComparison {
	faster: 'a' | 'b' | 'equal';
	speedup_ratio: number;
	significant: boolean;
	p_value: number;
	percent_difference: number;
	effect_size: number;
	effect_magnitude: 'negligible' | 'small' | 'medium' | 'large';
	ci_overlap: boolean;
	recommendation: string;
}
```

### Baseline Storage and Regression Detection

Compare benchmark results against a saved baseline for CI/CD regression detection.
The functions are pure, so a caller does the file I/O, storing the baseline as the
text `benchmark_baseline_serialize` returns:

```ts
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {Benchmark} from '@fuzdev/fuz_util/benchmark.ts';
import {
	benchmark_baseline_create,
	benchmark_baseline_serialize,
	benchmark_baseline_parse,
	benchmark_baseline_compare,
	benchmark_baseline_format,
	benchmark_baseline_format_json,
} from '@fuzdev/fuz_util/benchmark_baseline.ts';

const DIR = 'benchmark';
const FILE = `${DIR}/baseline.json`;

const bench = new Benchmark();
bench.add('parse', () => parse(input));
bench.add('format', () => format(data));
await bench.run();

// Save current results as the baseline, only with `--save`: a run that always saved
// would compare its results with themselves
if (process.argv.includes('--save')) {
	const baseline = benchmark_baseline_create(bench.results(), {
		git_commit: null, // or the host's commit and branch
		git_branch: null,
		runtime_version: process.version,
	});
	await mkdir(DIR, {recursive: true});
	await writeFile(FILE, benchmark_baseline_serialize(baseline));
}

// Read the saved baseline, treating a missing or unusable file as none
const stored = await readFile(FILE, 'utf-8').catch(() => null);
const parsed = stored === null ? null : benchmark_baseline_parse(stored);
if (parsed && !parsed.ok) console.warn(`Ignoring baseline: ${parsed.message}`);

const comparison = benchmark_baseline_compare(bench.results(), parsed?.ok ? parsed.baseline : null, {
	runtime_version: process.version,
	regression_threshold: 1.2, // Only flag regressions 20%+ slower
	staleness_warning_days: 7, // Warn if baseline > 7 days old
});

if (comparison.regressions.length > 0) {
	console.log(benchmark_baseline_format(comparison));
	process.exit(1); // Fail CI
}

// JSON output for programmatic use
console.log(benchmark_baseline_format_json(comparison, {pretty: true}));
```

**Features:**

- Records the git commit and branch the caller passes
- Validates with `@fuzdev/fuz_schema` schemas, and `benchmark_baseline_parse` says why text holds no usable baseline (`invalid` or `version_mismatch`); replacing the file is up to the caller
- Categorizes results: regressions, improvements, unchanged, methodology_changed, new, removed
- Welch's t-test for statistical significance (sample-corrected std_dev), not raw ratios
- Per-row `noise_warning` when cv or outlier ratio is high enough to undermine the significance call (see [Caveats](#caveats) §5)
- Methodology drift detection when per-task budget changes between baseline and current (see [Caveats](#caveats) §4)
- Configurable regression threshold to reduce noise
- Staleness warnings for old baselines
- Runtime version mismatch surfaced in the comparison header
- Optional `metadata` passthrough for run-level context (corpus identity, versions, hardware notes — see [Caveats](#caveats) §7)
- Regressions sorted by `percent_difference` (most severe first); methodology_changed sorted by name
- JSON output format for CI integration

**API:**

```ts
// Build a baseline, and turn it into the text to store
const baseline = benchmark_baseline_create(results, {
	git_commit: string | null,
	git_branch: string | null,
	runtime_version: string,            // like `process.version`
	metadata?: Record<string, unknown>, // opt-in passthrough (see Caveats §7)
});
const text = benchmark_baseline_serialize(baseline);

// Parse stored text
const parsed = benchmark_baseline_parse(text);
// parsed.ok ? parsed.baseline : parsed.kind ('invalid' | 'version_mismatch'), parsed.message

// Compare with options (baseline null when there is none)
const result = benchmark_baseline_compare(results, baseline, {
	runtime_version: string,
	regression_threshold?: number,     // minimum ratio to flag (default: 1.0); 1.1 or less has no effect unless `min_percent_difference` is lowered
	staleness_warning_days?: number,   // warn if older than N days
	min_percent_difference?: number,   // smallest difference that counts (default: 0.1)
	noise_warning_cv_threshold?: number,            // default: 0.3 (see Caveats §5)
	noise_warning_outlier_ratio_threshold?: number, // default: 0.1 (see Caveats §5)
});
// result.regressions (sorted by severity), result.improvements,
// result.unchanged, result.methodology_changed (the budget changed, so not compared),
// result.new_tasks, result.removed_tasks, result.comparisons (every compared task),
// result.runtime_version_changed,
// result.baseline_age_days, result.baseline_stale,
// result.baseline_metadata (verbatim from the baseline, null if absent)

// Human-readable summary
console.log(benchmark_baseline_format(result));

// JSON for CI/programmatic use
console.log(benchmark_baseline_format_json(result, {pretty?: boolean}));
```

### Browser Timing Precision

**Important**: Browser timing has reduced precision due to Spectre/Meltdown security mitigations:

| Environment | Precision                                       |
| ----------- | ----------------------------------------------- |
| Node.js     | ~1ns (nanosecond via `process.hrtime.bigint()`) |
| Chrome      | ~100μs (coarsened)                              |
| Firefox     | ~1ms (rounded)                                  |
| Safari      | ~100μs                                          |

For accurate nanosecond-precision benchmarks, **use Node.js**. Browser benchmarks are
still useful for relative comparisons but absolute timing values will be less precise.

### Async Functions

Async functions are fully supported. During warmup, the first call's return value
determines whether the measurement loop awaits each iteration:

```ts
bench.add('async', async () => await fetch(url));
bench.add('sync', () => compute(data));
```

**Conditional async** (a function that sometimes returns a Promise and sometimes
doesn't) requires the explicit `async: true` hint. Otherwise, when the first call
returns synchronously, no later Promise is awaited: the timings miss the asynchronous
work, and a rejection goes unhandled:

```ts
bench.add({
	name: 'conditional',
	fn: () => (cached ? cached : fetch(url)),
	async: true, // required — first call may be sync
});
```

If the first call returns a Promise, subsequent sync returns are safe: `await x`
on a non-Promise resolves to `x`.

### Memory Considerations

Each result includes raw `timings_ns` for custom analysis, which accumulates memory:

- Each iteration's timing is stored (8 bytes per sample)
- Fast functions collect up to `max_iterations` samples per task, 100,000 by default
- Multiple tasks multiply this usage

**Mitigation strategies**:

```ts
// 1. Limit iterations for memory-constrained environments
const bench = new Benchmark({
	max_iterations: 10000, // Cap samples
});

// 2. Clear results between runs if reusing a Benchmark instance
bench.reset(); // Clears results, keeps tasks
```

## Troubleshooting

### Unrealistically Fast Results

**Symptoms**: Benchmark completes in nanoseconds, results seem unrealistic

**Causes**:

- Function optimized away (no side effects)
- Return value not used

**Solutions**:

```ts
// Bad - might be optimized away
bench.add('test', () => {
	Math.sqrt(16);
});

// Good - capture result
let result;
bench.add('test', () => {
	result = Math.sqrt(16);
});

// Better - use result or make it observable
const results = [];
bench.add('test', () => {
	results.push(Math.sqrt(16));
});
```

### Inconsistent Results Between Runs

**Causes**:

- System load variations
- Not enough samples
- Non-deterministic code (random, timestamps, etc.)

**Solutions**:

```ts
// 1. Run multiple times and compare
// 2. Use consistent test data
const SEED = 12345;
const random = create_random_xoshiro(SEED); // from `@fuzdev/fuz_util/random_xoshiro.ts`

// 3. Increase sample size
const bench = new Benchmark({
	duration_ms: 10000,
	min_iterations: 100,
});
```

### NaN Results

If results show NaN, check:

```ts
const results = bench.results();
for (const r of results) {
	console.log(r.stats.failed_iterations); // Should be 0
	console.log(r.stats.sample_size); // Should be > 0
}
```

Common cause: no iteration measured above zero, as with a coarse timer. A
single sample also has no confidence interval or p-value.

## V8 Optimization Considerations

Understanding how V8's JIT compiler works helps explain benchmark behavior. The details change between
versions, so check a function on yours as in
[Checking Optimization Status](#checking-optimization-status-advanced).

### V8's Compilation Tiers

V8 (Node.js's JS engine) compiles code through multiple tiers:

1. **Ignition (Interpreter)**: First execution - interprets bytecode directly. Slowest but starts immediately.
2. **Sparkplug (Baseline)**: After a few calls - generates simple machine code without optimization. Fast startup, moderate performance.
3. **Maglev (Optimizing)**: After hundreds of calls or more - quickly generates machine code optimized with type feedback.
4. **TurboFan (Optimizing)**: After thousands of calls or more - generates highly optimized machine code based on type feedback. Fastest, but takes time to compile.

The call counts for the last two are for small functions on Node 24 and 26, and the thresholds change
between V8 versions. A function that loops a lot inside each call reaches those tiers in fewer calls.

**Why this matters for benchmarks:**

- The first few iterations may be 10-100x slower than optimized code
- The default 10 warmup iterations are too few for V8 to optimize a small function on Node 24 and 26, so that happens during measurement
- A fast function runs so many iterations that the slow first ones weigh little
- A slow function that stops near `min_iterations` may be measured partly before it's optimized, so it may need more warmup

**Recommendation**: For a slow function, raise `warmup_iterations` until the results stop changing:

```ts
const bench = new Benchmark({
	warmup_iterations: 500,
});
```

### Deoptimization

V8's TurboFan makes optimistic assumptions about types. If these assumptions are violated, V8 "deoptimizes" - falling back to slower code:

```ts
// This function might deoptimize if called with different types
function process(value) {
	return value.x + 1;
}

// V8 assumes 'value' is always the same shape
process({x: 1}); // Optimized for this shape
process({x: 2, y: 3}); // Different shape - may trigger deoptimization!
```

**Symptoms in benchmarks:**

- Sudden timing spikes mid-benchmark
- Inconsistent results between runs
- High variance that outlier detection doesn't fully explain

**Solutions:**

- Use consistent data types throughout the benchmark
- Ensure warmup uses representative data
- Check for "polymorphic" call sites (same function called with different types)

### Checking Optimization Status (Advanced)

For debugging, you can inspect V8's optimization status:

```bash
node --allow-natives-syntax your-benchmark.js
```

```ts
function check_optimization(fn) {
	// Force an optimization attempt. Without these lines, the status is what V8 did on its own.
	%PrepareFunctionForOptimization(fn);
	fn();
	%OptimizeFunctionOnNextCall(fn);
	fn();

	console.log(%GetOptimizationStatus(fn));
}
```

The status is a bitmask whose bits move between V8 versions. These are the ones that say
how the function runs:

| Status      | Node 24 | Node 26 |
| ----------- | ------- | ------- |
| optimized   | 16      | 8       |
| by Maglev   | 32      | 16      |
| by TurboFan | 64      | 32      |
| interpreted | 128     | 64      |

A function that V8 deoptimized loses the optimized bit until V8 optimizes it again. Run with
`--trace-deopt` to see each deoptimization and its reason.

For the rest, and for other versions, see `OptimizationStatus` in V8's
`src/runtime/runtime.h`, at the version in `process.versions.v8`.

**Note**: `--allow-natives-syntax` exposes internal V8 functions and should only be used for debugging, not in production code.

### Timer Overhead

Each iteration requires two `timer.now()` calls. On Node.js with `process.hrtime.bigint()`, this overhead is typically 20-50ns. For functions taking:

- **>1μs**: Timer overhead is <5% - negligible
- **100ns-1μs**: Timer overhead is 5-50% - noticeable
- **<100ns**: Timer overhead dominates - loop inside the task function to time many calls together

The library pre-allocates the timing array to avoid GC pressure during measurement, but timer overhead cannot be eliminated.

### Other Sources of Variance

| Source                    | Impact                      | Mitigation                                           |
| ------------------------- | --------------------------- | ---------------------------------------------------- |
| **Garbage Collection**    | 1-100ms pauses              | Use `--expose-gc` and trigger between tasks          |
| **CPU Frequency Scaling** | Variable clock speed        | Let CPU warm up, disable turbo boost for consistency |
| **Background Processes**  | Sporadic interference       | Close other applications, check system load          |
| **Thermal Throttling**    | Performance drops over time | Allow cooling between benchmark runs                 |
| **Memory Pressure**       | GC triggers more frequently | Monitor memory usage, increase heap size             |
| **Cache Effects**         | Cold vs warm cache          | Warmup iterations, consistent data access patterns   |

For the most accurate results, run benchmarks on a quiet system with consistent conditions.
