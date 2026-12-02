---
'@fuzdev/fuz_util': minor
---

feat: add lexical POSIX path functions to `path.ts` that load without `node:path` — `posix_normalize`, `posix_join`, `posix_resolve`, `posix_dirname`, `posix_basename` (with `node:path`'s optional suffix), `posix_extname`, `posix_relative` — read as `node:path`'s `posix` reads them, `posix_resolve` and `posix_relative` refusing a relative path instead of reading the working directory; and `to_file_url`, the `file:` URL of an absolute path as `pathToFileURL` writes it on POSIX, which `to_file_path` reads back from `new URL(url)`
