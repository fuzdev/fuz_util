---
'@fuzdev/fuz_util': minor
---

refactor: remove `create_deferred`, `Deferred`, and the `GR` constants

- use `Promise.withResolvers` and `PromiseWithResolvers` in place of the first two
- `GR` and its powers, such as `GR_2i`, have no replacement
