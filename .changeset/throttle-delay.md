---
'@fuzdev/fuz_util': minor
---

feat: `throttle` spaces calls by `delay`, and `debounce` is new

- `delay` is now the least time from when one call settles to when the next runs, so a call made in that time waits its turn instead of running at once, or is dropped with a `when` of `'leading'`
- `debounce` in `debounce.ts` runs once calls have stopped for `delay`, with `cancel` to drop the waiting call: use it in place of `throttle` where each call should restart the wait
- both have `flush`, which runs the waiting call without the rest of its wait, such as to save as a page hides
- a save that ran at once can now wait out `delay`, so call `flush` as the page hides
