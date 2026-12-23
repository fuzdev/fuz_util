# fuz_util

> TypeScript utility library - foundational utilities with no UI dependencies

fuz_util (`@fuzdev/fuz_util`) provides core TypeScript utilities used across the
`@fuzdev` ecosystem. It has no UI framework dependencies (no Svelte) and
focuses on pure TypeScript helpers.

For coding conventions, see the [fuz-stack skill](https://github.com/fuzdev/docs.fuz.dev).

## Gro commands

```bash
gro check     # typecheck, test, format check (run before committing)
gro typecheck # typecheck only (faster iteration)
gro test      # run tests with vitest
gro build     # build the package for production
```

## Scope

fuz_util is a **foundational utility library**:

- Pure TypeScript utilities (string, array, object, async, etc.)
- `@fuzdev/fuz_schema` schemas for common data structures (`PackageJson`)
- Svelte preprocessor helpers (type-only Svelte dependency, no runtime dep)
- No UI components
- Used by gro (build tools) and fuz (UI/stack)

## Key modules

### Data utilities

- `array.ts` - array manipulation helpers
- `object.ts` - object utilities
- `string.ts` - string manipulation
- `texts.ts` - UI text as data, every language side by side, read as
  functions in the current locale: `define_texts` (a library's English),
  `create_text_definers<L>()` (an app's `define_texts` and `extend_texts`
  over its languages; `extend_texts` adds them to a library's set, every key
  required, `null` for none yet), `create_texts`, `format_text` (`{name}`
  substitution, plural forms by `Intl.PluralRules` — any language may
  inflect a `{count}` — English fallback), and `split_text` (named markup
  slots in the language's order). A set is marked with a registered symbol,
  so `is_text_set` holds across loaded copies. No Svelte: fuz_ui's
  `SplitText` and its texts context build on it
- `json.ts` - JSON helpers
- `map.ts` - Map utilities
- `iterator.ts` - iterator helpers
- `bytes.ts` - binary data conversion (`to_bytes`)
- `hex.ts` - hex encoding (`to_hex`)
- `hash_schemas.ts` - hash vocabulary with no hashing, so no WASM: `FactHash`
  (fuz_schema `Branded` `blake3:`-prefixed digest), `FACT_HASH_PREFIX`,
  `FACT_HASH_EXACT` (what schemas validating a fact hash build on),
  `is_fact_hash`. Client code that only validates a fact hash imports
  from here — `hash_blake3.ts` and `fact_hash.ts` pull the WASM binary in and
  initialize it at module scope
- `hash_blake3.ts` - BLAKE3 hashing (`hash_blake3`, sync, 64-char hex;
  `blake3_ready`, via `@fuzdev/blake3-wasm`)
- `hash.ts` - Web Crypto digests (async, lowercase hex): `hash_sha256` and
  `hash_sha512` for interop with tools and formats that name them (like a
  `sha512sum` check), `hash_sha1` and `hash_sha384` for
  interop and inspection only (SHA-1 is broken; not for new formats); plus
  `hash_insecure`, a sync 32-bit DJB2 for cache keys and change detection, not
  collision-resistant and not a stable id to persist. BLAKE3, the native
  content hash, is in `hash_blake3.ts`. Which digest fills which role across
  the TS and Rust spines: the fuz-stack skill's `twin-impl.md` § Digests
- `fact_hash.ts` - fact-hash producers: `fact_hash_bytes`, `fact_hash_stream`,
  `fact_hash_verify`; no ref scanning (refs are declared via `FactPutOptions`)
- `fact_store.ts` - `FactStore` backend-agnostic content-addressed byte-store
  interface (`put` / `put_stream` / `get` / `delete` / `has` /
  `get_meta` / `get_refs`), `FactMeta`, `FactPutOptions` (`refs` are
  declared, never extracted from the bytes), `PutStreamOutcome` (the
  bounded-memory `put_stream` hash + size). Interface only — backend
  implementations live downstream (zero backend deps here)
- `fractional_index.ts` - lex-ordered key generation for ordered lists, where
  an insert moves no other key (`fractional_index_between`,
  `fractional_indices_between`; base62 alphabet, helper-side jitter,
  `FRACTIONAL_INDEX_REGEX` / `_LENGTH_MAX`)
- `diff.ts` - line + intra-line char diffs via greedy Myers (`diff_lines`
  with 1-based line numbers and `no_newline`, `diff_hunks` context grouping,
  `diff_segments` changed-char ranges, `format_diff`/`generate_diff`
  unified-diff text with `@@` headers; and the way in from git:
  `diff_lines_from_edits` rebuilds a `DiffLine` list from two texts plus
  `DiffEdit` `@@` regions (validated, a `Result`; inverse
  `diff_edits_from_lines`), `diff_hunks_parse` reads one file's patch text
  into `DiffHunk`s; both need exact-text git output, see their TSDoc; the
  real-git fixtures regenerate with `src/test/fixtures/diff_git/update.task.ts`)

### Async and timing

- `async.ts` - async utilities (wait, concurrent operations)
- `time.ts` - high-resolution timing, measurement, and formatting
- `throttle.ts` - merges fast calls into spaced ones, with configurable edges and `flush`
- `debounce.ts` - runs once calls have stopped, with `cancel` and `flush`
- `timings.ts` - performance timing

Key exports: `map_concurrent`, `each_concurrent` (concurrency-limited async),
`throttle` with `when` option
('leading' | 'trailing' | 'both').

### Benchmarking

Benchmarking library with nanosecond precision timing, comprehensive statistics
(mean, median, percentiles, outlier detection, confidence intervals), and
multiple output formats (`table()`, `markdown()`, `summary()`, `json()`).

**Workflow:**

```bash
npm run benchmark              # Run and compare against baseline
npm run benchmark:save         # Save new baseline (after intentional changes)
npm run benchmark:clean        # Remove the local baseline (forces next run to seed fresh)
npm run benchmark:slugify      # Run individual benchmark
npm run benchmark:deep_equal   # Run individual benchmark
```

Baseline stored in `src/benchmarks/baseline.json` (gitignored — local-only).
On gro's binary, `gro run --allow-run=git src/benchmarks/run.ts` (`--save` adds
`--allow-write=src/benchmarks '--allow-run-env=GIT_*,XDG_CONFIG_HOME,SUDO_UID'`), since
`run.ts` starts `git` and writes the baseline.

`benchmark_baseline.ts` is pure: `benchmark_baseline_create`, `_serialize`,
`_parse` (a `Result`), and a synchronous `_compare`; callers do the file I/O.

See `docs/benchmark.md` for full documentation.

### Types and validation

- `types.ts` - TypeScript utility types (union helpers, `OmitStrict`, `ArrayElement`);
  `Flavored` / `Branded` are imported from `@fuzdev/fuz_schema/schema.ts`, where they
  are defined
- `package_json.ts` - `PackageJson` `@fuzdev/fuz_schema` schema with gro extensions
  (glyph, logo, tagline, etc.); a loose object, so unknown keys pass through and
  the output is the input itself when nothing changed; `ExportValue` is a
  recursive type
- `pkg_json.ts` - `PkgJson`, the curated publish-safe subset of `PackageJson`
  (`Pick`ed from `pkg_json_keys`), plus `pkg_json_from_package_json` (the runtime
  strip keyed off the same `pkg_json_keys`, so the type and the strip can't drift)
- `library_json.ts` - `LibraryJson`, the raw `{pkg_json, source_json}` pair (all
  derived values are computed by the consumer, e.g. fuz_ui's `Library`, not stored
  here), and `library_json_from_modules` (convenience that builds a `LibraryJson`
  from a package.json + `svelte-docinfo` `modules`); the `SourceJson` wrapper types
  `modules` with `svelte-docinfo`'s `ModuleJsonInput` (optional peer dep —
  module/declaration schemas are owned by `svelte-docinfo`, not duplicated here)
- `package_helpers.ts` - framework-free package/repo derivation helpers over
  `PackageJson`: `repo_url_parse`, `repo_name_parse`, `repo_url_github_owner`,
  `url_github_file`, `url_npm_package`, `url_logo`, `package_is_published`
  (consumed by fuz_ui's `Library` and by build-time tooling)
- `result.ts` - Result type pattern
- `error.ts` - error utilities (`UnreachableError`, `unreachable` assertion, `to_error_message` thrown-value → string)
- `args.ts` - CLI argument parsing validated by `@fuzdev/fuz_schema` schemas

- `result.ts` - `Result<T, E>` discriminated union with `unwrap()` helper
- `args.ts` - `args_parse()` for CLI arguments with `@fuzdev/fuz_schema` object
  schemas, returning its `SchemaResult` (issues on failure); supports aliases
  (`meta(entry, {aliases: ['v']})`, declared on `SchemaMeta` here),
  `--no-flag` negation (a `no-x` pair given both ways resolves to the later of the keys kept once
  aliases give way — with `argv_parse`, the one given last), numeric coercion in `argv_parse`

### System utilities

- `fetch.ts` - `fetch_value`, fetch with caching, rate limit detection, ETag
  support; the caller passes `fetch` (required, no global default);
  `deserialize_cache` validates the cache with `@fuzdev/fuz_schema`
- `path.ts` - path utilities: `to_file_path`, `to_file_url` (the `file:` URL
  `pathToFileURL` writes; `to_file_path(new URL(url))` reads it back), and
  lexical `posix_*` functions (`normalize`, `join`, `resolve`, `dirname`,
  `basename`, `extname`, `relative`) that read paths as `node:path`'s `posix`
  does without importing it, so they load on any runtime and in the browser
- `log.ts` - `Logger` class with hierarchical children; reads no stream, and no
  environment but the `NODE_ENV` that `esm-env`'s `DEV` falls back to with no
  `development` or `production` export condition. Unconfigured, the level is
  `debug` when `DEV` is true and `info` otherwise, and colors are off. A root
  sets the process-wide defaults once with `configure_log_from_env`
  (`PUBLIC_LOG_LEVEL` and colors by `log_colors_detect`), or
  `configure_log_level` and `configure_log_colors`;
  a logger's own or an ancestor's `level` or `colors` wins

### Statistics

- `stats.ts` - statistical functions (mean, median, population and sample
  std_dev, percentiles, outlier detection, t-based confidence intervals via
  `stats_t_critical_95`, spread, and the A/A noise figure
  `stats_pairwise_deviation`)

### Testing helpers

- `testing.ts` - shared vitest assertions (`assert_property` for narrowing
  discriminated unions by a literal property value, `assert_rejects` for async
  rejection matching). Only depends on vitest, an optional peer.
- `recording_logger.ts` - `RecordingLogger`, a `Logger` that keeps what's logged
  for a test to read, children's included

### Svelte preprocessor utilities

- `svelte_preprocess_helpers.ts` - shared helpers for Svelte preprocessors (AST
  utilities, import management, string escaping). Uses `import type` from
  `svelte/compiler` for types only — no runtime Svelte dependency. Used by
  `svelte_preprocess_mdz` (mdz) and `svelte_preprocess_fuz_code` (fuz_code).

### Other

- `random.ts`, `random_xoshiro.ts`, `random_alea.ts` - random number generation
- `colors.ts` - RGB/HSL/hex conversions and `parse_hue`; `Hue` is an angle
  in degrees, shared with `oklch.ts`
- `oklch.ts` - OKLCH/OKLab ↔ sRGB conversions, sRGB gamut checks and safe
  max-chroma search, `oklch()` string helpers; tuple-returning by default,
  with `oklch_to_srgb_into` and gamut helpers that create no arrays, for hot
  loops
- `maths.ts` - math helpers
- `counter.ts` - counter utilities
- `dom.ts` - DOM utilities (isomorphic)
- `deep_equal.ts` - deep equality that also compares constructors, so `{}`
  isn't `[]`
- `function.ts` - function utilities (`noop`, `identity`, Thunk pattern)
- `regexp.ts` - regex helpers
- `url.ts` - URL utilities; `Url` is a `@fuzdev/fuz_schema` schema that checks the
  text with `URL.canParse` and returns it unchanged
- `print.ts` - formatted output with colors: `st` is plain until
  `configure_print_colors` sets a styler, as `style_text_ansi`, which writes
  the bytes of Node's `util.styleText` whatever the stream

- `function.ts` - `Thunk<T>` type and `unthunk()` for lazy evaluation

## Code style

- `snake_case` for most identifiers (files, variables, functions) instead of
  camelCase
- `PascalCase` for types, classes, and Svelte components
- explicit file extensions in imports
- tab indentation, 100 character width
- no re-exports - import directly from the source module (e.g., import baseline
  functions from `benchmark_baseline.ts`, not from `benchmark.ts`)
- no backwards compatibility preservation - breaking changes are acceptable

## Configuration

**Logger level and colors:** `log.ts` doesn't read `PUBLIC_LOG_LEVEL` from the
environment on its own. A root calls `configure_log_from_env` once, which reads
`PUBLIC_LOG_LEVEL` and the color variables from the record it's passed, so
`PUBLIC_LOG_LEVEL` sets the level only of a process whose root makes that call:

```bash
PUBLIC_LOG_LEVEL=debug node my_root.ts
```

Levels: `off`, `error`, `warn`, `info`, `debug`. Unconfigured, the level is
`debug` when `esm-env`'s `DEV` is true and `info` otherwise, and colors are off. fuz_util's
own Vitest setup (`src/test/vitest_setup.ts`) calls `configure_log_level('off')`.

**Timer auto-detection:** `timer_default` from `time.ts` automatically selects:

- `timer_node` (nanosecond precision via `process.hrtime.bigint()`) in Node.js
- `timer_browser` (millisecond precision via `performance.now()`) in browsers

Note: Browser timing is coarsened due to Spectre/Meltdown mitigations.

## What fuz_util does NOT include

- UI components (use fuz_ui)
- Svelte-specific UI code (use fuz_ui; preprocessor helpers are here)
- Build tooling (use gro)
- CSS utilities (use fuz_css)
- Source/declaration analysis types and schemas (use `svelte-docinfo`)
- Runtime/DOM-bound UI helpers (e.g. SvelteKit `$app/state` URL helpers live in
  fuz_ui); the framework-free package/repo derivation helpers are here in
  `package_helpers.ts`

## Project standards

- TypeScript strict mode
- tsv with tabs, 100 char width
- Node >= 22.15
- Tests in `src/test/` (not co-located)
- No runtime Svelte dependency (`svelte_preprocess_helpers.ts` uses type-only imports)

## Related projects

- [`fuz_css`](../fuz_css/CLAUDE.md) - CSS framework (depends on fuz_util)
- [`fuz_ui`](../fuz_ui/CLAUDE.md) - UI components (depends on fuz_util)
- [`gro`](../gro/CLAUDE.md) - build system (depends on fuz_util)
