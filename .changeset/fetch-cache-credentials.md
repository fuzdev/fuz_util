---
'@fuzdev/fuz_util': minor
---

fix: `fetch_value` caches by `token` and `request.headers` too

- with a shared cache, a request with one token could be answered with what another token got
- the cache key has a SHA-256 hash of them, and a request with neither keeps its key, so other entries of a saved cache are fetched again
- `to_fetch_value_cache_key` is now async, and takes the headers
- the debug log redacts every request header but the few known to be safe, not only `authorization`
