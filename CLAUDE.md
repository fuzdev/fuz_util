# fuz_util

> TypeScript utility library - foundational utilities with no UI dependencies

fuz_util (`@fuzdev/fuz_util`) provides core TypeScript utilities used across the
`@fuzdev` ecosystem, and needs no UI framework at runtime. It is published before
1.0, and minor releases carry breaking changes.

Conventions and standing rules: the
[fuz-stack skill](https://docs.fuz.dev/skills/fuz-stack).

```bash
gro check # typecheck, test, format check (run before committing)
```

It runs neither ESLint nor a build, which CI adds, and no benchmark. The tests
run on Node with no DOM, so what differs in a browser, like loading the BLAKE3
WASM, isn't covered. `vite.config.ts` points the `@fuzdev/fuz_util` imports of
the installed fuz_ui and the other `@fuzdev` packages at `src/lib/`, so removing
an export that one of them uses can break the site's build.

Where to look:

- **Choosing a module**: [Which module](#which-module).
- **What an export does**: its doc comment, and the module comment at the top of
  its `src/lib/*.ts` file where there is one.
- **Adding a module, or an import to one**:
  [Rules for modules](#rules-for-modules).
- **`fractional_index.ts`, `fact_store.ts`, `hash_schemas.ts`, or `diff.ts`**:
  [Twins and fixtures](#twins-and-fixtures).
- **Using or changing the benchmark library**: `docs/benchmark.md`.
- **The speed of `deep_equal`, `slugify`, or the random generators**:
  [Benchmarks](#benchmarks).

## What fuz_util does NOT include

- UI components (use fuz_ui)
- Svelte-specific UI code (use fuz_ui; preprocessor helpers are here)
- Build tooling (use gro)
- Host modules: the filesystem, spawning, the network, watching, env, and the
  process's argv (use gro's, at `@fuzdev/gro/*`); parsing an argv is here, in
  `args.ts`
- CSS utilities (use fuz_css)
- Source/declaration analysis types and schemas (use `svelte-docinfo`)
- Runtime/DOM-bound UI helpers (e.g. SvelteKit `$app/state` URL helpers live in
  fuz_ui); the framework-free package/repo derivation helpers are here in
  `package_helpers.ts`

## Rules for modules

- **No host modules.** Nothing in `src/lib` imports a `node:` module or one of
  gro's host modules, and no test holds that: keep to it in a new module. A
  function that needs the host takes it from its caller: `fetch_value` takes
  `fetch` (required, no global default), `configure_log_from_env` takes the
  environment and whether the streams are terminals, `argv_parse` takes the
  argv, and with `benchmark_baseline.ts` callers do the file I/O. `time.ts` does
  read the `process` global, where there is one.
- **No import from a package built on this one.** gro, fuz_css, fuz_code, mdz,
  and fuz_ui are dev dependencies here and depend on fuz_util, so importing one
  in `src/lib` works in this repo and makes a cycle for consumers.
- **No `dependencies`.** `esm-env` and `@fuzdev/fuz_schema` are required peers.
  The other peers are optional, so an import of one stays in the modules that
  have it: `@fuzdev/blake3-wasm` in `hash_blake3.ts` and `fact_hash.ts`, and
  `vitest` in `testing.ts`. Import only types from `svelte` and `@types/estree`,
  in `svelte_preprocess_helpers.ts`, and from `svelte-docinfo`, in
  `library_json.ts`. Nothing in `src/lib` may need Svelte at runtime.

## Which module

Where the file names don't settle it:

- **A failure the caller handles**: `Result` in `result.ts`. For the message of
  a caught value, `to_error_message` in `error.ts`.
- **Nominal types**: `Flavored` / `Branded` are imported from
  `@fuzdev/fuz_schema/schema.ts`, where they are defined.
- **Work over many items at once**: `async.ts`, with `map_concurrent`,
  `each_concurrent`, `map_concurrent_settled`, and `AsyncSemaphore`. Where items
  depend on each other, `run_dag` in `dag.ts`, or `topological_sort` in
  `sort.ts` for the order alone.
- **Calls that come too fast**: `throttle.ts` merges them into spaced ones, and
  `debounce.ts` runs once calls have stopped. `throttle`'s `'trailing'` isn't a
  debounce.
- **A cache with a size limit**: `lru_map.ts`.
- **Timing**: `time.ts` has the clocks and one-off measurements in nanoseconds
  (browser timing is coarsened, so benchmark on Node), `timings.ts` records
  named operations in milliseconds, and `benchmark.ts` compares functions.
- **Statistics**: `stats.ts` for any numbers, `benchmark_stats.ts` for benchmark
  timings.
- **Hashing content**: `hash_blake3.ts`, or `fact_hash.ts` for a
  `blake3:`-prefixed `FactHash`; no ref scanning (refs are declared via
  `FactPutOptions`). In a browser, await `blake3_ready` first.
- **Validating a fact hash**: `hash_schemas.ts` - hash vocabulary with no
  hashing, so no WASM. Client code that only validates a fact hash imports from
  here — `hash_blake3.ts` and `fact_hash.ts` pull the WASM binary in and
  initialize it at module scope.
- **Any other digest**: `hash.ts` - Web Crypto digests (async, lowercase hex):
  `hash_sha256` and `hash_sha512` for interop with tools and formats that name
  them (like a `sha512sum` check), `hash_sha1` and `hash_sha384` for interop and
  inspection only (SHA-1 is broken; not for new formats); plus `hash_insecure`,
  a sync 32-bit DJB2 for cache keys and change detection, not
  collision-resistant and not a stable id to persist. Which digest fills which
  role across the TS and Rust spines: the fuz-stack skill's `twin-impl.md`
  § Digests.
- **The order of a user-sorted list**: `fractional_index.ts` - lex-ordered key
  generation for ordered lists, where an insert moves no other key.
- **Seeded random numbers**: `random_xoshiro.ts` for a numeric seed,
  `random_alea.ts` for a string or several, passed to the helpers of
  `random.ts`, except `shuffle`, which takes
  `(min, max) => random_int(min, max, prng)`.
- **UI text, in one language or several**: `texts.ts`. No Svelte: fuz_ui's
  `SplitText` and its texts context build on it.
- **`package.json` data**: `package_json.ts` has the schema of the whole file.
  `pkg_json.ts` - `PkgJson`, the curated publish-safe subset of `PackageJson`,
  for anything that reaches a client. `library_json.ts` - `LibraryJson`, the raw
  `{pkg_json, source_json}` pair (all derived values are computed by the
  consumer, e.g. fuz_ui's `Library`, not stored here). `package_helpers.ts`
  derives URLs and names.
- **Paths**: `path.ts`, whose lexical `posix_*` functions read paths as
  `node:path`'s `posix` does without importing it, so they load on any runtime
  and in the browser. `slugify`, which makes a URL slug from text, is here too.
- **CLI arguments**: `args.ts`, `argv_parse` and then `args_parse` with a
  `@fuzdev/fuz_schema` object schema.
- **Terminal styles**: `print.ts`, whose `st` is plain until
  `configure_print_colors` sets a styler. That doesn't color the logger, which
  `configure_log_from_env` or `configure_log_colors` does.
- **A Svelte preprocessor**: `svelte_preprocess_helpers.ts`. Used by
  `svelte_preprocess_mdz` (mdz) and `svelte_preprocess_fuz_code` (fuz_code).
- **Tests**: `testing.ts` for vitest assertions, and `recording_logger.ts` -
  `RecordingLogger`, a `Logger` that keeps what's logged for a test to read,
  children's included.

## Logger

`PUBLIC_LOG_LEVEL` does nothing on its own. A process's entry point (its root)
calls `configure_log_from_env` once, which sets the level from
`PUBLIC_LOG_LEVEL` and the colors from the color variables and whether the
streams are terminals, all passed in by the root. A root can also set the
process-wide defaults with `configure_log_level` and `configure_log_colors`. A
logger's own or an ancestor's `level` or `colors` wins.

`log.ts` reads no stream. The one environment variable it reads is `NODE_ENV`,
through `esm-env`'s `DEV`, when neither the `development` nor the `production`
export condition is set. Unconfigured, the level is `debug` when `DEV` is true
and `info` otherwise, and colors are off. fuz_util's own Vitest setup
(`src/test/vitest_setup.ts`) calls `configure_log_level('off')`.

## Twins and fixtures

- **`fractional_index.ts`** and the Rust `fuz_sys::fractional_index` in
  [fuz](https://github.com/fuzdev/fuz) must generate the same keys when `jitter`
  is `false` here. The Rust side has no jitter.
  `src/test/fractional_index_vectors.json` is duplicated there byte for byte,
  and both test suites assert it. When a change fails it, fix the
  implementation, not the vectors: changing them changes which keys are
  generated, in both repos together.
- **`fact_store.ts`** is the interface only: backend implementations live
  downstream (zero backend deps here). `refs` are declared, never extracted from
  the bytes. The Rust crate `fuz_fact` has a twin of the interface.
- **`hash_schemas.ts`**: the Rust `fuz_auth` and `fuz_crypto` check fact hashes
  by the same grammar, and no test here holds the two sides together. A change
  to `FACT_HASH_EXACT` lands in both repos.
- **`diff.ts`**: `diff_lines_from_edits` and `diff_hunks_parse` both need
  exact-text git output, see their TSDoc. The real-git fixtures regenerate with
  `src/test/fixtures/diff_git/update.task.ts`, which runs the installed git.

## Benchmarks

`npm run benchmark` runs `src/benchmarks/run.ts`, which times `slugify` and
`deep_equal` against a saved baseline. The other files in `src/benchmarks/` run
on their own. Baseline stored in `src/benchmarks/baseline.json` (gitignored —
local-only).

See `docs/benchmark.md` for full documentation, with the grants that the suite
needs on gro's binary.
