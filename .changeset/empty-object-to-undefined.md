---
'@fuzdev/fuz_util': minor
---

break: `transform_empty_object_to_undefined` returns numbers, `true`, arrays, dates, maps, and other values that are not plain objects as they are. To migrate, check for an empty array yourself where you relied on `[]` giving `undefined`
