---
'@fuzdev/fuz_util': patch
---

fix: `Benchmark` refuses a `NaN` option, and `add` refuses a task when the suite's `min_iterations` is above 100,000, the default `max_iterations`, unless the suite or the task raises `max_iterations` or the task lowers `min_iterations`
