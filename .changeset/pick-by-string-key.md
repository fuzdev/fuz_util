---
'@fuzdev/fuz_util': minor
---

break: `pick_by` types the `key` of its callback as `string`, which it always is, so comparing it to a number, or annotating it as anything narrower than `string`, is a type error. To migrate, annotate it as `string` or not at all, and compare it with the string, like `key === '1'`
