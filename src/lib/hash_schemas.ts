/**
 * The `FactHash` type, its pattern, and its guard, without the hashing.
 *
 * This module imports no WASM. `hash_blake3.ts` and `fact_hash.ts` import
 * `@fuzdev/blake3-wasm` and initialize it at module scope, which in a browser fetches the binary
 * at page load. So client code that only validates a hash imports from here.
 *
 * @module
 */

import type { Branded } from '@fuzdev/fuz_schema/schema.ts';

/** Algorithm prefix on every fact hash. The colon is the separator. */
export const FACT_HASH_PREFIX = 'blake3:';

/**
 * Anchored pattern for full-string validation: `blake3:` plus exactly 64
 * lowercase hex chars. Schemas that validate a fact hash build on it, e.g.
 * `pipe(string, regex(FACT_HASH_EXACT))`.
 */
export const FACT_HASH_EXACT = /^blake3:[0-9a-f]{64}$/;

/**
 * A fact hash: `blake3:` and 64 lowercase hex characters. It's branded, so a plain string isn't
 * one. `fact_hash_bytes` and `fact_hash_stream` make one from content. `is_fact_hash`, or a schema
 * that outputs it, checks a string that already holds one.
 */
export type FactHash = Branded<string, 'FactHash'>;

/** Whether all of `s` matches `FACT_HASH_EXACT`, which narrows it to a `FactHash`. */
export const is_fact_hash = (s: string): s is FactHash => FACT_HASH_EXACT.test(s);
