---
'@fuzdev/fuz_util': patch
---

fix: `deep_equal` compares the bytes of `DataView` subclasses, and of two `DataView`s that come from the same other realm
