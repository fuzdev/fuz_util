---
'@fuzdev/fuz_util': patch
---

fix: `run_dag` rejects when `max_concurrency` is under 1, where 0 waited forever
