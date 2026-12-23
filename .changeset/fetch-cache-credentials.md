---
'@fuzdev/fuz_util': minor
---

fix: `fetch_value` caches by `token` and `request.headers` too

- with a shared cache, a request with one token could be answered with what another token got
- the cache key has a SHA-256 hash of `token` and of the headers `accept`, `accept-language`, `content-type`, and `x-github-api-version`; a request with any other header, or with an option in `request` but `method`, `headers`, and `signal`, skips the cache and logs a warning
- a request with neither a token nor headers keeps its key, so other entries of a saved cache are fetched again; it still reads the old entries, whoever they were fetched for, so delete a cache file that was filled with a `token`, `request.headers`, or `request.body`
- in a browser, a cached request with a token or headers needs a secure context (HTTPS or localhost), and rejects without one
- a URL that ends in the text of another request's `params` no longer gets that request's entry
- `to_fetch_value_cache_key` is now async, and takes the headers
