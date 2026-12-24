# @fuzdev/fuz_util

[<img src="static/logo.svg" alt="a green sauropod wearing a brown belt" align="right" width="256" height="256">](https://util.fuz.dev/)

> utility belt for JS 🦕 ancient not extinct

**[util.fuz.dev](https://util.fuz.dev)**

design:

- kitchen-sink utilities library - sorry, I wish it weren't so, JS made me do it
- dependencies are optional ([`svelte`](https://github.com/sveltejs/svelte),
  [`@fuzdev/blake3-wasm`](https://github.com/fuzdev/blake3), `svelte-docinfo`,
  `vitest`, `@types/node`, `@types/estree`) except two required peers:
  [`esm-env`](https://github.com/benmccann/esm-env) and
  [`@fuzdev/fuz_schema`](https://github.com/fuzdev/fuz_schema), which has no
  dependencies of its own; its schemas back `PackageJson`, `Url`, `fetch.ts`,
  `args.ts`, and `benchmark_baseline.ts`, and brand `FactHash`
- mix of JS module environments - browser-only and universal
- mostly small pure functions
- all TypeScript, for styles and Svelte and SvelteKit
  see <a href="https://github.com/fuz-dev/fuz">@fuzdev/fuz_ui</a>
- complements the modern web platform, drops legacy quickly
- kinda minimal in many ways but also not, treeshakes well
- includes a benchmarking library with rich statistical analysis

This library has no AI features by design, for that see [zzz](https://github.com/fuzdev/zzz).

fuz_util is part of the [Fuz stack](https://www.fuz.dev/stack)
([intro post](https://www.fuz.dev/blog/1-fuz-is-a-free-software-stack-for-human-agency), [@fuzdev](https://github.com/fuzdev)).

## Usage

Install from [npm](https://www.npmjs.com/package/@fuzdev/fuz_util):

```bash
npm i -D @fuzdev/fuz_util
```

Import modules at their full paths:

```ts
import {type Result, unwrap} from '@fuzdev/fuz_util/result.ts';
import {random_int} from '@fuzdev/fuz_util/random.ts';
```

`.ts` imports also work:

```ts
import {deep_equal} from '@fuzdev/fuz_util/deep_equal.ts';
```

Docs at [util.fuz.dev/docs](https://util.fuz.dev/docs).

## Features

### Benchmarking

See [`docs/benchmark.md`](docs/benchmark.md).

## Build

```bash
npm run build
# or
gro build
```

## Test

For more see [Vitest](https://github.com/vitest-dev/vitest)
and [Gro's test docs](https://github.com/feltjs/gro/blob/main/src/docs/test.md).

```bash
gro test
gro test filepattern1 filepatternB
gro test -- --forwarded-args 'to vitest'
```

## Deploy

[Deploy](https://github.com/feltjs/gro/blob/main/src/docs/deploy.md)
(build, commit, and push) to the `deploy` branch, e.g. for GitHub Pages:

```bash
npm run deploy
# or
gro deploy
```

## Credits 🐢<sub>🐢</sub><sub><sub>🐢</sub></sub>

My sister Lisa helped me with the logo -
[instagram.com/lisaeatkinson](https://www.instagram.com/lisaeatkinson/) -
she's a designer and currently looking for work

## Contributing

[fuz.dev/contributing](https://www.fuz.dev/contributing)

## License [🐦](https://wikipedia.org/wiki/Free_and_open-source_software)

[0BSD](LICENSE)
