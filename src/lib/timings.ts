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

	constructor(decimals?: number) {
		this.decimals = decimals;
	}

	/**
	 * Starts timing `key`, and returns a function that stops it, records the time, and returns it.
	 * While `key` is still running, another start of it is recorded as `key_2`, then `key_3`. Once it
	 * has stopped, starting it again replaces its recorded time.
	 *
	 * Call the returned function once: a second call returns 0, or stops a later start of the same
	 * key.
	 */
	start(key: TimingsKey, decimals = this.decimals): () => number {
		const final_key = this.#next_key(key);
		this.#stopwatches.set(final_key, create_stopwatch(decimals));
		this.#timings.set(final_key, undefined); // initializing to preserve order
		return () => this.#stop(final_key);
	}

	#next_key(key: TimingsKey): TimingsKey {
		if (!this.#stopwatches.has(key)) return key;
		let i = 2;
		while (true) {
			const next = key + '_' + i++;
			if (!this.#stopwatches.has(next)) return next;
		}
	}

	#stop(key: TimingsKey): number {
		const stopwatch = this.#stopwatches.get(key);
		if (!stopwatch) return 0; // TODO maybe warn?
		this.#stopwatches.delete(key);
		const timing = stopwatch();
		this.#timings.set(key, timing);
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
	 * `timings` erases the time recorded for it here.
	 */
	merge(timings: Timings): void {
		for (const [key, timing] of timings.entries()) {
			this.#timings.set(
				key,
				timing === undefined ? undefined : (this.#timings.get(key) ?? 0) + timing
			);
		}
	}

	// clear(): void {
	// 	this.stopwatches.clear();
	// 	this.timings.clear();
	// }
	// toJSON() {} ?????
}
