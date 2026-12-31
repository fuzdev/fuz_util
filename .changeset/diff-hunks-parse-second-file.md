---
'@fuzdev/fuz_util': patch
---

fix: `diff_hunks_parse` fails on a second `diff --git` file after one with headers and no hunks, as it does after a hunk
