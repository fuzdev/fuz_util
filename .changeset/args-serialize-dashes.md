---
'@fuzdev/fuz_util': patch
---

fix: `args_serialize` writes a value that starts with `-`, and any value of a `no-` key, as `--flag=value`, and puts the positionals from the first that starts with `-` last, after `--`, so `argv_parse` reads them back
