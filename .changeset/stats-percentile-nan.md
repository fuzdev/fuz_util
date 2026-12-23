---
'@fuzdev/fuz_util': patch
---

fix: `stats_percentile` ignores `NaN` values, and returns `NaN` for a `p` outside 0 to 1
