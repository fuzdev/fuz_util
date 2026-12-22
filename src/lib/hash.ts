/**
 * SHA digests by the Web Crypto API, for interop with tools and formats that name them, and a
 * fast non-cryptographic hash. For hashing content with no format to match, use BLAKE3,
 * `hash_blake3` in `hash_blake3.ts`.
 *
 * In a browser the SHA functions need a secure context, such as HTTPS or localhost. On a plain
 * HTTP page `crypto.subtle` is undefined and they reject.
 *
 * @module
 */

import { to_hex } from './hex.ts';

const encoder = new TextEncoder();

const hash_webcrypto = async (algorithm: string, data: BufferSource | string): Promise<string> => {
	const buffer = typeof data === 'string' ? encoder.encode(data) : data;
	const digested = await crypto.subtle.digest(algorithm, buffer);
	return to_hex(new Uint8Array(digested));
};

/**
 * The SHA-1 digest of `data`, as 40 lowercase hex characters. A string is hashed as its
 * UTF-8 bytes.
 *
 * SHA-1 is broken for collision resistance: use it only to match an existing
 * format or tool, never to authenticate content.
 */
export const hash_sha1 = (data: BufferSource | string): Promise<string> =>
	hash_webcrypto('SHA-1', data);

/**
 * The SHA-256 digest of `data`, as 64 lowercase hex characters. A string is hashed as its
 * UTF-8 bytes.
 */
export const hash_sha256 = (data: BufferSource | string): Promise<string> =>
	hash_webcrypto('SHA-256', data);

/**
 * The SHA-384 digest of `data`, as 96 lowercase hex characters. A string is hashed as its
 * UTF-8 bytes.
 */
export const hash_sha384 = (data: BufferSource | string): Promise<string> =>
	hash_webcrypto('SHA-384', data);

/**
 * The SHA-512 digest of `data`, as 128 lowercase hex characters. A string is hashed as its
 * UTF-8 bytes.
 */
export const hash_sha512 = (data: BufferSource | string): Promise<string> =>
	hash_webcrypto('SHA-512', data);

/**
 * A fast non-cryptographic 32-bit hash, DJB2 (`hash * 33 + c`, seeded with 5381), as 8 lowercase
 * hex characters.
 *
 * It's for cache keys and change detection where a collision does no harm. Even short strings
 * collide, such as `'ab'` and `'bA'`. The output isn't a stable format, so persist it only in a
 * cache that can be rebuilt.
 *
 * A string is hashed by its UTF-16 code units and a buffer by its bytes, so a non-ASCII string
 * and its UTF-8 bytes don't match.
 */
export const hash_insecure = (data: BufferSource | string): string => {
	let hash = 5381;
	if (typeof data === 'string') {
		for (let i = 0; i < data.length; i++) {
			hash = ((hash << 5) + hash + data.charCodeAt(i)) | 0;
		}
	} else {
		const bytes: Uint8Array =
			data instanceof Uint8Array
				? data
				: data instanceof ArrayBuffer
					? new Uint8Array(data)
					: new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
		for (const byte of bytes) {
			hash = ((hash << 5) + hash + byte) | 0;
		}
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
};
