---
'@fuzdev/fuz_util': patch
---

fix: `Benchmark` ignores `only` on a task that also sets `skip`, where it kept the tasks without `only` from running
