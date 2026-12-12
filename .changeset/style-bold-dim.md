---
'@fuzdev/fuz_util': minor
---

feat: `StyleName` in `print.ts` gains `bold` and `dim`, which `style_text_ansi` writes as Node's `util.styleText` does: SGR 1 and 2, both closed by SGR 22. Because they share that close, a nested `bold` or `dim` ends an outer one, which re-opens after the kept close. A consumer's own `StyleText` must now accept both names
