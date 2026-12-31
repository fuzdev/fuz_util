---
'@fuzdev/fuz_util': patch
---

fix: `deserialize_cache` throws a `SchemaError` for JSON that isn't an array of `[key, item]` pairs, where `null` and `""` loaded as an empty cache
