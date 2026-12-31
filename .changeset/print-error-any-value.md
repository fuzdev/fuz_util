---
'@fuzdev/fuz_util': patch
---

fix: `print_error` gives text for values that don't convert to a string, such as `Object.create(null)`, and for a `message` or `stack` that isn't a string
