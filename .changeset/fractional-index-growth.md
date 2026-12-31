---
'@fuzdev/fuz_util': minor
---

break: `fractional_index_between` keeps keys short in a list that grows at one end, or always right after or right before one item, where keys grew by a character every 31 or so inserts and it threw after about 6,000. Order and stored keys are unaffected: existing keys stay valid, and new ones sort among them. With `{jitter: false}`, keys past the last or first digit differ, those of `fractional_indices_between` too: `('z', null)` gives `'z01'`, was `'zV'`, and `(null, '1')` gives `'0zz'`, was `'0V'`. To migrate, regenerate any such keys pinned in tests or fixtures; keys stored in lists need nothing
