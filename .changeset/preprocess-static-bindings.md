---
'@fuzdev/fuz_util': patch
---

fix: `build_static_bindings` leaves out a `const` that the template declares again, gives the instance script's declarations precedence over the module's, resolves a module `const` in the instance script, and reads `export const`
