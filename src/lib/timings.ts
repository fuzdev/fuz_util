import { round } from './maths.ts';

/**
 * Returns the milliseconds since the stopwatch was started or last reset. A `reset` of `true` then
 * restarts it.
 */
export type Stopwatch = (reset?: boolean) => number;

/** Starts a `Stopwatch` that rounds to `decimals` places. */
export const create_stopwatch = (decimals = 2): Stopwatch => {
	let start = performance.now();
	return (reset = false) => {
		const end = performance.now();
		const elapsed = round(Number(end - start), decimals); // eslint-disable-line @typescript-eslint/no-unnecessary-type-conversion
		if (reset) start = end;
		return elapsed;
	};
};

export type TimingsKey = string | number;

/** Measures several operations, recording the milliseconds each took under a key. */
export class Timings {
	/** The decimal places that times are rounded to, 2 if `undefined`. */
	readonly decimals: number | undefined;

	readonly #timings: Map<TimingsKey, number | undefined> = new Map();
	readonly #stopwatches: Map<TimingsKey, Stopwatch> = new Map();
	/** Times merged onto keys that are running, added when each key stops. */
	readonly #merged: Map<TimingsKey, number> = new Map();

	constructor(decimals?: number) {
		this.decimals = decimals;
	}

	/**
	 * Starts timing `key`, and returns a function that stops it, records the time, and returns it.
	 * While `key` is still running, another start of it is recorded under the first of `key_2`,
	 * `key_3`, and so on that isn't running. Starting a key that has stopped replaces its recorded
	 * time, `key_2` included.
	 *
	 * Only the first call of the returned function stops anything. Another returns 0.
	 */
	start(key: TimingsKey, decimals = this.decimals): () => number {
		const final_key = this.#next_key(key);
		const stopwatch = create_stopwatch(decimals);
		this.#stopwatches.set(final_key, stopwatch);
		this.#timings.set(final_key, undefined); // initializing to preserve order
		return () => this.#stop(final_key, stopwatch);
	}

	#next_key(key: TimingsKey): TimingsKey {
		if (!this.#stopwatches.has(key)) return key;
		let i = 2;
		while (true) {
			const next = key + '_' + i++;
			if (!this.#stopwatches.has(next)) return next;
		}
	}

	#stop(key: TimingsKey, stopwatch: Stopwatch): number {
		// already stopped, and maybe started again since
		if (this.#stopwatches.get(key) !== stopwatch) return 0; // TODO maybe warn?
		this.#stopwatches.delete(key);
		const timing = stopwatch();
		this.#timings.set(key, timing + (this.#merged.get(key) ?? 0));
		this.#merged.delete(key);
		return timing;
	}

	/** The time recorded for `key`, or 0 if there's none or it's still running. */
	get(key: TimingsKey): number {
		const timing = this.#timings.get(key);
		if (timing === undefined) return 0; // TODO maybe warn?
		return timing;
	}

	/** Each key with its time, `undefined` while it's running, in the order the keys were added. */
	entries(): IterableIterator<[TimingsKey, number | undefined]> {
		return this.#timings.entries();
	}

	/**
	 * Adds the times in `timings` to these, summing those with the same key. A key still running in
	 * `timings` adds nothing to a time recorded here. A time merged onto a key still running here is
	 * added when that key stops.
	 */
	merge(timings: Timings): void {
		for (const [key, timing] of timings.entries()) {
			if (this.#stopwatches.has(key)) {
				if (timing !== undefined) this.#merged.set(key, (this.#merged.get(key) ?? 0) + timing);
				continue;
			}
			const existing = this.#timings.get(key);
			this.#timings.set(key, timing === undefined ? existing : (existing ?? 0) + timing);
		}
	}

	// clear(): void {
	// 	this.stopwatches.clear();
	// 	this.timings.clear();
	// }
	// toJSON() {} ?????
}
