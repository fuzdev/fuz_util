---
'@fuzdev/fuz_util': patch
---

fix: the default `min_iterations` of a `Benchmark` task is lowered to its `max_iterations`, so a task can set `max_iterations: 10` alone. In a saved baseline, tasks that take a `max_iterations` below 30 from the suite, with no `min_iterations` set, are listed as `methodology_changed` until it's saved again
