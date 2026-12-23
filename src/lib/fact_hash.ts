/**
 * Functions that hash bytes into a `FactHash`, the `blake3:`-prefixed form of what `hash_blake3`
 * returns as bare hex.
 *
 * Importing this module imports `hash_blake3.ts` and its WASM, so in a browser await
 * `blake3_ready` before hashing. Code that only validates a fact hash imports
 * `hash_schemas.ts`.
 *
 * @module
 */

import { hash_stream } from '@fuzdev/blake3-wasm';

import { hash_blake3 } from './hash_blake3.ts';
import { FACT_HASH_PREFIX, type FactHash } from './hash_schemas.ts';
import { to_hex } from './hex.ts';

/** Hashes `data` into a fact hash. A string is hashed as its UTF-8 bytes. */
export const fact_hash_bytes = (data: Uint8Array | string): FactHash =>
	(FACT_HASH_PREFIX + hash_blake3(data)) as FactHash;

/** Hash a `ReadableStream<Uint8Array>` into a fact hash without buffering the full content. */
export const fact_hash_stream = async (stream: ReadableStream<Uint8Array>): Promise<FactHash> =>
	(FACT_HASH_PREFIX + to_hex(await hash_stream(stream))) as FactHash;

/** Whether `bytes` hash to `hash_value`. A malformed hash is `false`, not an error. */
export const fact_hash_verify = (hash_value: FactHash, bytes: Uint8Array): boolean =>
	fact_hash_bytes(bytes) === hash_value;
