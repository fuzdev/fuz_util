---
'@fuzdev/fuz_util': patch
---

fix: `json_stringify_deterministic` writes boxed primitives as `JSON.stringify` does. The text and any hash of data that holds one, or an own `__proto__` key, change, and of no other data.
