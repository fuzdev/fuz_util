---
'@fuzdev/fuz_util': patch
---

fix: `Benchmark` refuses a `NaN` option, and a suite `min_iterations` above 100,000, the default `max_iterations`, unless the suite's `max_iterations` is raised too
