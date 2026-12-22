/**
 * The interface of a content-addressed byte store, where a fact is a run of bytes stored
 * under its `FactHash`. It has no implementation here, and names no backend. The Rust crate
 * `fuz_fact` has a twin of this interface.
 *
 * @module
 */

import type { FactHash } from './hash_schemas.ts';

/** What a `FactStore.put` or `put_stream` records beside the bytes. */
export interface FactPutOptions {
	/** Advisory, and not part of the hash. `get_meta` reads it back, as `null` when omitted. */
	content_type?: string;
	/**
	 * The facts this one references. A store records exactly these, and never scans the bytes for
	 * more.
	 */
	refs?: Array<FactHash>;
}

/** What `FactStore.put_stream` stored. */
export interface PutStreamOutcome {
	hash: FactHash;
	/** The stream's length in bytes. */
	size: number;
}

/** What `FactStore.get_meta` returns. */
export interface FactMeta {
	content_type: string | null;
	/** In bytes. */
	size: number;
	created_at: Date;
	/**
	 * Whether the bytes are stored apart from this metadata, such as in a file, and not
	 * embedded beside it. Where they are is left out so that reads go through `FactStore.get`,
	 * which verifies them.
	 */
	external: boolean;
}

/** A content-addressed byte store, which holds each distinct run of bytes once, under its hash. */
export interface FactStore {
	/**
	 * Stores `bytes` and returns their hash. Bytes the store already holds return the same
	 * hash, and the `content_type` and `refs` of the first put stay.
	 */
	put: (bytes: Uint8Array, options?: FactPutOptions) => Promise<FactHash>;

	/**
	 * The streaming twin of `put`, for a body too large to hold in memory: the bytes are hashed
	 * as they arrive, with a bounded amount buffered.
	 *
	 * The bytes are counted as they're read, so `max_bytes` holds when a declared length is
	 * wrong or absent.
	 *
	 * @throws Error once the stream passes `max_bytes`
	 */
	put_stream: (
		stream: ReadableStream<Uint8Array>,
		max_bytes: number,
		options?: FactPutOptions
	) => Promise<PutStreamOutcome>;

	/**
	 * The fact's bytes, or `null` when the store has no such fact, or when externally stored
	 * bytes can't be read or don't match the hash.
	 *
	 * An implementation verifies externally stored bytes on each read. It may return embedded
	 * ones unverified.
	 */
	get: (hash: FactHash) => Promise<Uint8Array | null>;

	/**
	 * Whether the store has the fact. `get` still returns `null` for one whose bytes are unavailable.
	 */
	has: (hash: FactHash) => Promise<boolean>;

	/** Metadata about a stored fact. Returns `null` when not found. */
	get_meta: (hash: FactHash) => Promise<FactMeta | null>;

	/**
	 * The hashes the fact was declared to reference, in no set order. Also `[]` when the store
	 * has no such fact, which `has` tells apart.
	 */
	get_refs: (hash: FactHash) => Promise<Array<FactHash>>;

	/**
	 * Deletes a fact and returns its size in bytes and its `external_url`, the recorded location
	 * of externally stored bytes, `null` when they were embedded. Returns `null` when the store
	 * has no such fact.
	 *
	 * The store doesn't check whether other facts or records still reference it, and doesn't
	 * remove externally stored bytes. The caller does that with `external_url`, whose shape it
	 * validates first, since the store returns whatever was recorded.
	 */
	delete: (hash: FactHash) => Promise<{ size: number; external_url: string | null } | null>;
}
