---
'@fuzdev/fuz_util': minor
---

fix: correct edge cases across the helpers

- `throttle` queues a call that `cb` makes before its first `await`, instead of overlapping it, and surfaces the rejection of a call that a queued one waits on
- `map_concurrent_settled` rejects when its iterable throws, instead of never settling, and all three concurrency helpers start nothing after an abort from inside `fn` or the iterable, reject when a generator throws as the last calls finish, and close a generator they stop taking from
- `fetch_value` returns `undefined` for a `HEAD`, a 204 and a 205, reads `request.method` in any case, and leaves the content type of a body that isn't a string to `Request`
- `topological_sort` reports a cycle that exists, and finds it in linear time
- `json_stringify_deterministic` keeps an own `__proto__` key
- `should_exclude_path` answers the same each time for a `RegExp` with the `g` or `y` flag
- `print_error` takes `null`, `undefined` and symbols, `UnreachableError` takes symbols, and `print_value` takes symbols and prints an object that `JSON.stringify` refuses as `[object Object]` instead of throwing
- `print_ms`, `print_number_with_separators`, `format_number` and `time_format_adaptive` format negative numbers and long fractions correctly
- `truncate` returns a string that fits even when the suffix wouldn't, and `levenshtein_distance` counts past 65,535
- `Timings.merge` keeps a recorded time when the other's is still running, and an old stop function leaves a later start of its key alone
- `is_editable` and `is_interactive` count `contenteditable="plaintext-only"`, and `is_iframed` is `true` when reading the top window throws
