---
'@fuzdev/fuz_util': patch
---

fix: `resolve_component_names` leaves out an import that the template declares again, such as a snippet parameter, and a module script's import that the instance script declares again
