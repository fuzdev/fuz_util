---
'@fuzdev/fuz_util': patch
---

fix: `stats_percentile` returns the infinity, not `NaN`, between two equal infinities or `-Infinity` and a finite value
