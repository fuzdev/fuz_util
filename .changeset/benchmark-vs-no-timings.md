---
'@fuzdev/fuz_util': patch
---

fix: `benchmark_format_table` and `benchmark_format_markdown` show `-` in the "vs" column when the task or the baseline has no valid timings, not `NaNx`, `Infinityx`, or `0.00x`. `Benchmark.summary` leaves out its "Speed difference" line when a task has none
