---
'@fuzdev/fuz_util': patch
---

fix: `string_display_width` counts hangul syllables, compatibility jamo, fullwidth forms, kana that isn't halfwidth, and emoji such as `⭐` as 2 columns, and symbols such as `✓` as 1
