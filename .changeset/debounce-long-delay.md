---
'@fuzdev/fuz_util': patch
---

fix: `debounce` waits out a `delay` over 2^31 - 1 ms, `Infinity` included
