/**
 * Synchronous BLAKE3 hashing, by `@fuzdev/blake3-wasm`.
 *
 * In a browser, importing this module starts fetching the WASM binary: await
 * `blake3_ready` before the first hash.
 *
 * @module
 */

import { hash, init } from '@fuzdev/blake3-wasm';

import { to_hex } from './hex.ts';
import { to_bytes } from './bytes.ts';

/**
 * Resolves once `hash_blake3` can be called, which on Node is as soon as this module is imported.
 * Rejects if a browser fails to load the WASM.
 */
export const blake3_ready = init();

/**
 * The BLAKE3 hash of `data`, as 64 lowercase hex characters. A string is hashed as its UTF-8 bytes.
 * In a browser it throws until `blake3_ready` resolves.
 */
export const hash_blake3 = (data: Uint8Array | BufferSource | string): string =>
	to_hex(hash(to_bytes(data)));
