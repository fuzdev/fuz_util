---
'@fuzdev/fuz_util': patch
---

fix: `to_bytes` throws a `TypeError` for a value that isn't a string, an `ArrayBuffer`, or a view, such as a number or a `SharedArrayBuffer`, which gave empty bytes
