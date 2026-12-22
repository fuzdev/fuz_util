export type LruMapOnEvict<K, V> = (key: K, value: V) => void;

export interface LruMapOptions<K, V> {
	/**
	 * Called with the entry that a `set` evicted to make room. It isn't called for a value that
	 * `delete` or `clear` removes, or that `set` overwrites.
	 *
	 * It runs after the new entry is inserted, so if it throws, `set` throws with the map
	 * already updated.
	 */
	on_evict?: LruMapOnEvict<K, V>;
}

/**
 * A map of at most `capacity` entries, which evicts the least recently used one to make room
 * for a new key. `get` and `set` count as a use. `has`, `peek`, and iterating don't.
 *
 * Iteration goes from the least to the most recently used. As with `Map`, an iterator is a
 * live view: a `get` or `set` during iteration moves the entry to the end, where the same
 * iteration reaches it again, so a loop that gets every key never ends. Iterate over a copy
 * instead, such as `[...lru.entries()]`.
 *
 * @example
 * ```ts
 * const cache = new LruMap<string, ImageBitmap>(100, {
 *   on_evict: (_key, bitmap) => bitmap.close(),
 * });
 * cache.set('a.png', bitmap_a);
 * cache.set('b.png', bitmap_b);
 * cache.get('a.png'); // 'b.png' is now the least recently used
 * ```
 */
export class LruMap<K, V> {
	readonly capacity: number;

	/** In order of use, since a use deletes the entry and inserts it again at the end. */
	readonly #map: Map<K, V> = new Map();
	readonly #on_evict: LruMapOnEvict<K, V> | undefined;

	/** @throws Error if `capacity` is not a positive integer */
	constructor(capacity: number, options?: LruMapOptions<K, V>) {
		if (!(capacity >= 1) || !Number.isInteger(capacity)) {
			throw new Error(`LruMap capacity must be a positive integer, got ${capacity}`);
		}
		this.capacity = capacity;
		this.#on_evict = options?.on_evict;
	}

	get size(): number {
		return this.#map.size;
	}

	/** Returns the value for `key` and marks it as most recently used, which `peek` doesn't. */
	get(key: K): V | undefined {
		const map = this.#map;
		const value = map.get(key);
		// distinguish a stored `undefined` from a missing key; skips the extra `has` on the hot path
		if (value === undefined && !map.has(key)) return undefined;
		map.delete(key);
		map.set(key, value as V);
		return value;
	}

	/** Returns the value for `key` without affecting eviction order. */
	peek(key: K): V | undefined {
		return this.#map.get(key);
	}

	/** Checks for `key` without affecting eviction order. */
	has(key: K): boolean {
		return this.#map.has(key);
	}

	/**
	 * Sets `value` for `key` and marks it as most recently used. A new key at capacity evicts
	 * the least recently used entry.
	 */
	set(key: K, value: V): this {
		const map = this.#map;
		if (map.delete(key)) {
			map.set(key, value);
			return this;
		}
		if (map.size >= this.capacity) {
			const on_evict = this.#on_evict;
			if (on_evict !== undefined) {
				const entry = map.entries().next().value!;
				map.delete(entry[0]);
				map.set(key, value);
				on_evict(entry[0], entry[1]);
				return this;
			}
			const lru_key = map.keys().next().value as K;
			map.delete(lru_key);
		}
		map.set(key, value);
		return this;
	}

	delete(key: K): boolean {
		return this.#map.delete(key);
	}

	clear(): void {
		this.#map.clear();
	}

	[Symbol.iterator](): IterableIterator<[K, V]> {
		return this.#map[Symbol.iterator]();
	}

	keys(): IterableIterator<K> {
		return this.#map.keys();
	}

	values(): IterableIterator<V> {
		return this.#map.values();
	}

	entries(): IterableIterator<[K, V]> {
		return this.#map.entries();
	}
}
