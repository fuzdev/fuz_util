---
'@fuzdev/fuz_util': patch
---

fix: `json_embed` escapes backslashes and carriage returns, so its source evaluates to the same data when a string has a quote, a backslash, or a control character
