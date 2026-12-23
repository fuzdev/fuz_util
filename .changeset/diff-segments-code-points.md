---
'@fuzdev/fuz_util': patch
---

fix: `diff_segments` compares whole code points when it joins ranges, so one never splits a surrogate pair. With `join_gap: 0` they stay exact.
