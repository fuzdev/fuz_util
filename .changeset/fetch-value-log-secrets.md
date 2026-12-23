---
'@fuzdev/fuz_util': patch
---

fix: `fetch_value` keeps secrets out of its logs and error messages

- URLs are printed without their query or hash.
- Request and response headers are logged by name, with values only for `accept`, `accept-language`, `content-type`, `if-modified-since`, `last-modified`, and `x-github-api-version`.
- Fetched and cached values are no longer logged at `debug`.
- The errors for an invalid URL, a URL with credentials, an invalid `token` or header, and a body that is not JSON no longer quote the secret in it. The last one names the status of the response.
