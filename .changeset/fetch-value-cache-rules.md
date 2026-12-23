---
'@fuzdev/fuz_util': patch
---

fix: `fetch_value` uses `cache` only for a response that can answer a later call

- Only `GET`, `HEAD`, and `POST` use the cache, so a repeated `PUT`, `PATCH`, or `DELETE` is always sent, with a warning.
- A redirected response is stored without its `etag` or `last-modified`, so without `return_early_from_cache` it is fetched in full each time. A 304 from a URL that now redirects is not trusted: the request is sent again in full.
- Only a 200 or a 203 without `cache-control: no-store` is stored, so a 202 is not returned as the answer. Another successful response removes the older entry.
- A cached `POST` is sent again without `if-none-match`, which a server can answer with a 412.
- A 304 to a request that sent no `etag` or `last-modified` of an entry throws.
