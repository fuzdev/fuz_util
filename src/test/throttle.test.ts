import { test, assert, describe, vi, beforeEach, afterEach } from 'vitest';

import { throttle, type ThrottleOptions } from '#lib/throttle.ts';
import { wait } from '#lib/async.ts';
import { assert_rejects } from '#lib/testing.ts';

test('throttles calls to a function', async () => {
	const results: Array<string> = [];
	const fn = throttle(async (name: string) => {
		results.push(name + '_run');
		await wait();
		results.push(name + '_done');
	});

	const promise_a = fn('a'); // called immediately
	const promise_b = fn('b'); // discarded
	const promise_c = fn('c'); // discarded
	const promise_d = fn('d'); // called at trailing edge

	assert.ok(promise_a !== promise_b);
	assert.strictEqual(promise_b, promise_c);
	assert.strictEqual(promise_b, promise_d);

	assert.deepEqual(results, ['a_run']); // called immediately

	await promise_a;

	assert.deepEqual(results, ['a_run', 'a_done']);

	await wait();

	assert.deepEqual(results, ['a_run', 'a_done', 'd_run']);

	await promise_b;

	assert.deepEqual(results, ['a_run', 'a_done', 'd_run', 'd_done']);
});

test('calls functions in sequence', async () => {
	const results: Array<string> = [];
	const fn = throttle(async (name: string) => {
		results.push(name + '_run');
		await wait();
		results.push(name + '_done');
	});

	const promise_a = fn('a'); // called immediately

	assert.deepEqual(results, ['a_run']); // called immediately

	await promise_a;

	assert.deepEqual(results, ['a_run', 'a_done']);

	const promise_b = fn('b'); // called immediately

	assert.deepEqual(results, ['a_run', 'a_done', 'b_run']); // called immediately

	assert.ok(promise_a !== promise_b);

	await promise_b;

	assert.deepEqual(results, ['a_run', 'a_done', 'b_run', 'b_done']);
});

test("throttles calls to a function with when='trailing'", async () => {
	const results: Array<string> = [];
	const fn = throttle(
		async (name: string) => {
			results.push(name + '_run');
			await wait();
			results.push(name + '_done');
		},
		{ when: 'trailing' }
	);

	const promise_a = fn('a'); // discarded
	const promise_b = fn('b'); // discarded
	const promise_c = fn('c'); // discarded
	const promise_d = fn('d'); // called at trailing edge

	assert.strictEqual(promise_a, promise_b);
	assert.strictEqual(promise_a, promise_c);
	assert.strictEqual(promise_a, promise_d);

	assert.deepEqual(results, []); // no immediate call

	await wait();

	assert.deepEqual(results, ['d_run']);

	await promise_a;

	assert.deepEqual(results, ['d_run', 'd_done']);

	const promise_e = fn('e'); // called at trailing edge

	assert.ok(promise_a !== promise_e);
	assert.deepEqual(results, ['d_run', 'd_done']);

	await wait();

	assert.deepEqual(results, ['d_run', 'd_done', 'e_run']);

	await promise_e;

	assert.deepEqual(results, ['d_run', 'd_done', 'e_run', 'e_done']);

	const promise_f = fn('f'); // discarded
	const promise_g = fn('g'); // called at trailing edge

	assert.ok(promise_e !== promise_f);
	assert.ok(promise_f === promise_g);
	assert.deepEqual(results, ['d_run', 'd_done', 'e_run', 'e_done']);

	await wait();

	assert.deepEqual(results, ['d_run', 'd_done', 'e_run', 'e_done', 'g_run']);

	await promise_g;

	assert.deepEqual(results, ['d_run', 'd_done', 'e_run', 'e_done', 'g_run', 'g_done']);
});

test('throttles with non-zero delay', async () => {
	const results: Array<string> = [];
	const fn = throttle(
		async (name: string) => {
			results.push(name + '_run');
			await wait();
			results.push(name + '_done');
		},
		{ delay: 10 }
	);

	const promise_a = fn('a'); // called immediately
	assert.deepEqual(results, ['a_run']);

	// While 'a' is pending, queue 'b' then 'c' — 'c' replaces 'b'
	const promise_b = fn('b');
	void fn('c');

	await promise_a;
	assert.deepEqual(results, ['a_run', 'a_done']);

	// Wait for the delay timer to fire and the flush to execute
	await wait(20);
	await promise_b;

	// 'c' should have been called (trailing), not 'b'
	assert.isTrue(results.includes('c_run'));
	assert.isFalse(results.includes('b_run'));
});

test("throttles calls to a function with when='leading'", async () => {
	const results: Array<string> = [];
	const fn = throttle(
		async (name: string) => {
			results.push(name + '_run');
			await wait();
			results.push(name + '_done');
		},
		{ when: 'leading' }
	);

	const promise_a = fn('a'); // called immediately
	const promise_b = fn('b'); // discarded
	const promise_c = fn('c'); // discarded
	const promise_d = fn('d'); // discarded

	assert.strictEqual(promise_a, promise_b);
	assert.strictEqual(promise_a, promise_c);
	assert.strictEqual(promise_a, promise_d);

	assert.deepEqual(results, ['a_run']); // called immediately

	await promise_a;

	assert.deepEqual(results, ['a_run', 'a_done']);

	const promise_e = fn('e'); // called immediately

	assert.ok(promise_a !== promise_e);

	assert.deepEqual(results, ['a_run', 'a_done', 'e_run']); // called immediately

	await promise_e;

	assert.deepEqual(results, ['a_run', 'a_done', 'e_run', 'e_done']);

	const promise_f = fn('f'); // called immediately
	const promise_g = fn('g'); // discarded

	assert.ok(promise_e !== promise_f);
	assert.ok(promise_f === promise_g);

	assert.deepEqual(results, ['a_run', 'a_done', 'e_run', 'e_done', 'f_run']); // called immediately

	await promise_g;

	assert.deepEqual(results, ['a_run', 'a_done', 'e_run', 'e_done', 'f_run', 'f_done']);
});

/**
 * Creates a callback whose calls each run until the test settles them by name,
 * logging `name_run` when a call starts and `name_done` or `name_failed` when it settles.
 */
const create_gated_callback = () => {
	const log: Array<string> = [];
	const gates: Map<string, PromiseWithResolvers<void>> = new Map();
	const cb = async (name: string): Promise<void> => {
		log.push(name + '_run');
		const gate = Promise.withResolvers<void>();
		gates.set(name, gate);
		try {
			await gate.promise;
		} catch (error) {
			log.push(name + '_failed');
			throw error;
		}
		log.push(name + '_done');
	};
	const gate = (name: string): PromiseWithResolvers<void> => {
		const found = gates.get(name);
		assert.ok(found, `expected a running call named '${name}'`);
		return found;
	};
	return { log, cb, gate };
};

describe('throttle with fake timers', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	test("a call made while the trailing call runs still runs with when='both'", async () => {
		vi.useFakeTimers();
		const { log, cb, gate } = create_gated_callback();
		const fn = throttle(cb, { delay: 10 });

		const promise_a = fn('a'); // leading
		const promise_b = fn('b'); // trailing
		assert.deepEqual(log, ['a_run']);

		gate('a').resolve();
		await promise_a;
		await vi.advanceTimersByTimeAsync(10);
		assert.deepEqual(log, ['a_run', 'a_done', 'b_run']);

		const promise_c = fn('c'); // made while the trailing call runs
		assert.ok(promise_c !== promise_b);

		// the next call waits for the running one, then `delay`
		await vi.advanceTimersByTimeAsync(100);
		assert.deepEqual(log, ['a_run', 'a_done', 'b_run']);

		gate('b').resolve();
		await promise_b;
		await vi.advanceTimersByTimeAsync(9);
		assert.deepEqual(log, ['a_run', 'a_done', 'b_run', 'b_done']);
		await vi.advanceTimersByTimeAsync(1);
		assert.deepEqual(log, ['a_run', 'a_done', 'b_run', 'b_done', 'c_run']);

		gate('c').resolve();
		await promise_c;
		assert.deepEqual(log, ['a_run', 'a_done', 'b_run', 'b_done', 'c_run', 'c_done']);
	});

	test("a call made while the trailing call runs still runs with when='trailing'", async () => {
		vi.useFakeTimers();
		const { log, cb, gate } = create_gated_callback();
		const fn = throttle(cb, { delay: 10, when: 'trailing' });

		const promise_a = fn('a');
		await vi.advanceTimersByTimeAsync(10);
		assert.deepEqual(log, ['a_run']);

		const promise_b = fn('b'); // discarded
		const promise_c = fn('c'); // made while the trailing call runs
		assert.ok(promise_b !== promise_a);
		assert.strictEqual(promise_b, promise_c);

		await vi.advanceTimersByTimeAsync(100);
		assert.deepEqual(log, ['a_run']); // never overlaps the running call

		gate('a').resolve();
		await promise_a;
		await vi.advanceTimersByTimeAsync(10);
		assert.deepEqual(log, ['a_run', 'a_done', 'c_run']);

		gate('c').resolve();
		await promise_c;
		assert.deepEqual(log, ['a_run', 'a_done', 'c_run', 'c_done']);
	});

	test("a call made during the delay after a call completes joins the trailing call with when='both'", async () => {
		vi.useFakeTimers();
		const { log, cb, gate } = create_gated_callback();
		const fn = throttle(cb, { delay: 10 });

		const promise_a = fn('a');
		const promise_b = fn('b');
		gate('a').resolve();
		await promise_a;

		const promise_c = fn('c'); // nothing runs, but the trailing call is still queued
		assert.strictEqual(promise_c, promise_b);
		assert.deepEqual(log, ['a_run', 'a_done']);

		await vi.advanceTimersByTimeAsync(10);
		assert.deepEqual(log, ['a_run', 'a_done', 'c_run']);
		gate('c').resolve();
		await promise_c;
	});

	/** Runs calls that each take 5ms, and returns when each started. */
	const run_starts = async (
		when: 'both' | 'leading' | 'trailing',
		calls: Array<[at: number, name: string]>
	): Promise<Array<string>> => {
		vi.useFakeTimers();
		const begun = performance.now();
		const starts: Array<string> = [];
		const fn = throttle(
			async (name: string) => {
				starts.push(`${name} at ${performance.now() - begun}`);
				await wait(5);
			},
			{ delay: 10, when }
		);
		for (const [at, name] of calls) setTimeout(() => void fn(name), at);
		await vi.advanceTimersByTimeAsync(1000);
		return starts;
	};

	const spacing_cases: Array<
		[when: 'both' | 'leading' | 'trailing', calls: Array<[number, string]>, starts: Array<string>]
	> = [
		// `c` is made as the queued call comes due, and before its timer fires
		[
			'both',
			[
				[0, 'a'],
				[2, 'b'],
				[15, 'c']
			],
			['a at 0', 'c at 15']
		],
		// `a` settles at 5, so `cb` is free at 15
		[
			'both',
			[
				[0, 'a'],
				[6, 'b'],
				[14, 'c']
			],
			['a at 0', 'c at 15']
		],
		[
			'both',
			[
				[0, 'a'],
				[2, 'b']
			],
			['a at 0', 'b at 15']
		],
		[
			'both',
			[
				[0, 'a'],
				[15, 'b']
			],
			['a at 0', 'b at 15']
		],
		[
			'both',
			[
				[0, 'a'],
				[100, 'b']
			],
			['a at 0', 'b at 100']
		],
		[
			'leading',
			[
				[0, 'a'],
				[2, 'b'],
				[14, 'c'],
				[16, 'd']
			],
			['a at 0', 'd at 16']
		],
		// `b` runs from 10 to 15, so a call made while it runs waits until 25
		[
			'trailing',
			[
				[0, 'a'],
				[9, 'b'],
				[11, 'c']
			],
			['b at 10', 'c at 25']
		],
		[
			'trailing',
			[
				[0, 'a'],
				[100, 'b']
			],
			['a at 10', 'b at 110']
		]
	];
	test.each(spacing_cases)(
		"keeps `delay` between calls with when='%s' for %j",
		async (when, calls, starts) => {
			assert.deepStrictEqual(await run_starts(when, calls), starts);
		}
	);

	test("a call dropped in the delay returns the last promise with when='leading'", async () => {
		vi.useFakeTimers();
		const fn = throttle(() => Promise.resolve(), { delay: 10, when: 'leading' });
		const first = fn();
		await first;
		assert.strictEqual(fn(), first);
		await vi.advanceTimersByTimeAsync(10);
		assert.notStrictEqual(fn(), first);
	});

	describe.each(['both', 'trailing'] as const)(
		"a rejected trailing call with when='%s'",
		(when) => {
			test('rejects its promise and later calls still run', async () => {
				vi.useFakeTimers();
				const { log, cb, gate } = create_gated_callback();
				const fn = throttle(cb, { delay: 10, when });

				const promise_a = fn('a'); // leading with 'both', discarded with 'trailing'
				const promise_b = fn('b'); // trailing
				if (when === 'both') {
					gate('a').resolve();
					await promise_a;
				}
				await vi.advanceTimersByTimeAsync(10);
				assert.include(log, 'b_run');

				gate('b').reject(new Error('trailing failed'));
				await assert_rejects(() => promise_b, /trailing failed/);
				assert.include(log, 'b_failed');

				// the throttle is not stuck: a later call and one made while it runs both run
				const promise_c = fn('c');
				assert.ok(promise_c !== promise_b);
				await vi.advanceTimersByTimeAsync(10);
				assert.include(log, 'c_run');
				const promise_d = fn('d');
				gate('c').resolve();
				await promise_c;
				await vi.advanceTimersByTimeAsync(10);
				assert.include(log, 'd_run');
				gate('d').resolve();
				await promise_d;
				assert.include(log, 'd_done');
			});
		}
	);
});

test('a rejected leading call rejects only its own promise', async () => {
	const fn = throttle(async (name: string) => {
		await wait();
		throw new Error(name + ' failed');
	});
	// an unhandled rejection from the throttle's own bookkeeping fails the run
	await assert_rejects(() => fn('a'), /a failed/);
	await assert_rejects(() => fn('b'), /b failed/);
});

test('a call that `cb` makes before its first `await` is queued', async () => {
	let running = 0;
	let most = 0;
	let calls = 0;
	const fn = throttle(async () => {
		most = Math.max(most, ++running);
		if (++calls < 3) void fn();
		await wait();
		running--;
	});
	await fn();
	await vi.waitFor(() => assert.strictEqual(calls, 3));
	assert.strictEqual(most, 1);
});

test('a call after `cb` throws before returning a promise still runs', async () => {
	let calls = 0;
	const fn = throttle((): Promise<void> => {
		if (++calls === 1) throw new Error('sync');
		return Promise.resolve();
	});
	assert.throws(() => fn(), 'sync');
	await fn();
	assert.strictEqual(calls, 2);
});

test('waits out the rest of `delay` when a timer fires early', async () => {
	vi.useFakeTimers();
	try {
		const now = performance.now.bind(performance);
		let early = 0;
		vi.spyOn(performance, 'now').mockImplementation(() => now() - early);
		const runs: Array<number> = [];
		const fn = throttle(
			() => {
				runs.push(performance.now());
				return Promise.resolve();
			},
			{ delay: 10 }
		);
		await fn();
		void fn();
		early = 0.5; // the clock now reads less than the timer waited
		await vi.advanceTimersByTimeAsync(10);
		assert.strictEqual(runs.length, 1);
		await vi.advanceTimersByTimeAsync(1);
		assert.strictEqual(runs.length, 2);
		assert.isAtLeast(runs[1]! - runs[0]!, 10);
	} finally {
		vi.restoreAllMocks();
		vi.useRealTimers();
	}
});

test('a `cb` that returns no promise throws each time, and never sticks', () => {
	const fn = throttle((() => {}) as unknown as () => Promise<void>);
	assert.throws(() => fn(), TypeError);
	assert.throws(() => fn(), TypeError);
});

test("a call dropped after `cb` throws still settles with when='leading'", async () => {
	const fn = throttle(
		(): Promise<void> => {
			throw new Error('sync');
		},
		{ delay: 1000, when: 'leading' }
	);
	assert.throws(() => fn(), 'sync');
	await fn();
});

test('the rejection of a call nobody handles surfaces, though another is queued', async () => {
	const unhandled: Array<unknown> = [];
	const listeners = process.listeners('unhandledRejection');
	process.removeAllListeners('unhandledRejection');
	process.on('unhandledRejection', (reason) => unhandled.push(reason));
	try {
		const error = new Error('first');
		const first = Promise.withResolvers<void>();
		const calls = [first.promise, Promise.resolve()];
		const fn = throttle(() => calls.shift()!);
		void fn();
		const queued = fn();
		await wait(5); // the queued call is now waiting on the first
		first.reject(error);
		await queued;
		await wait();
		assert.deepStrictEqual(unhandled, [error]);
	} finally {
		process.removeAllListeners('unhandledRejection');
		for (const listener of listeners) process.on('unhandledRejection', listener);
	}
});

describe('`flush`', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	/** A throttled function whose calls take 10ms, and the log of them. */
	const setup = (when?: ThrottleOptions['when']) => {
		const log: Array<string> = [];
		const fn = throttle(
			async (name: string) => {
				log.push(name + '_run');
				await wait(10);
				log.push(name + '_done');
			},
			{ delay: 1000, when }
		);
		return { fn, log };
	};

	test('starts a call waiting out `delay` at once, and only once', async () => {
		const { fn, log } = setup();
		void fn('a');
		await vi.advanceTimersByTimeAsync(10);
		void fn('b');
		const queued = fn('c');
		assert.strictEqual(fn.flush(), queued);
		assert.deepStrictEqual(log, ['a_run', 'a_done', 'c_run']); // before anything is awaited
		await vi.advanceTimersByTimeAsync(10);
		await queued;

		// the next call still waits `delay` from when the flushed one settled
		void fn('d');
		await vi.advanceTimersByTimeAsync(999);
		assert.deepStrictEqual(log, ['a_run', 'a_done', 'c_run', 'c_done']);
		await vi.advanceTimersByTimeAsync(1);
		assert.deepStrictEqual(log, ['a_run', 'a_done', 'c_run', 'c_done', 'd_run']);
		await vi.advanceTimersByTimeAsync(5000);
		assert.strictEqual(log.length, 6);
	});

	test('starts a call queued behind a running one as that one settles', async () => {
		const { fn, log } = setup();
		void fn('a');
		void fn('b');
		const flushed = fn.flush();
		void fn('c'); // replaces the arguments of the flushed call
		assert.deepStrictEqual(log, ['a_run']);
		await vi.advanceTimersByTimeAsync(10);
		assert.deepStrictEqual(log, ['a_run', 'a_done', 'c_run']);
		void fn('d'); // the flush was for the call before
		await vi.advanceTimersByTimeAsync(10);
		await flushed;
		await vi.advanceTimersByTimeAsync(999);
		assert.deepStrictEqual(log, ['a_run', 'a_done', 'c_run', 'c_done']);
		await vi.advanceTimersByTimeAsync(1);
		assert.strictEqual(log.at(-1), 'd_run');
	});

	test('starts the first call at once with a `when` of `trailing`', async () => {
		const { fn, log } = setup('trailing');
		void fn('a');
		assert.deepStrictEqual(log, []);
		void fn.flush();
		assert.deepStrictEqual(log, ['a_run']);
		await vi.advanceTimersByTimeAsync(5000);
		assert.deepStrictEqual(log, ['a_run', 'a_done']);
	});

	test('with nothing queued, returns the running call, then a resolved promise', async () => {
		for (const when of ['both', 'leading'] as const) {
			const { fn, log } = setup(when);
			await fn.flush();
			const running = fn('a');
			assert.strictEqual(fn.flush(), running);
			await vi.advanceTimersByTimeAsync(10);
			await running;
			assert.notStrictEqual(fn.flush(), running);
			await fn.flush();
			await vi.advanceTimersByTimeAsync(5000);
			assert.deepStrictEqual(log, ['a_run', 'a_done']);
		}
	});

	test('rejects as the queued call does, though the running one rejected too', async () => {
		let count = 0;
		const fn = throttle(
			async () => {
				const error = new Error(`broke_${++count}`);
				await wait(10);
				throw error;
			},
			{ delay: 1000 }
		);
		const first = assert_rejects(() => fn(), /broke_1/);
		void fn().catch(() => {});
		const flushed = assert_rejects(() => fn.flush(), /broke_2/);
		await vi.advanceTimersByTimeAsync(20);
		await first;
		await flushed;
	});
});

test('a queued call waits out a delay longer than a timer can, and flush runs it', async () => {
	let calls = 0;
	const fn = throttle(
		async () => {
			calls++;
		},
		{ delay: Infinity }
	);
	await fn();
	const set_timeout = vi.spyOn(globalThis, 'setTimeout');
	const queued = fn();
	const { calls: timers } = set_timeout.mock;
	assert.deepStrictEqual(
		timers.map(([, ms]) => ms),
		[2 ** 31 - 1]
	);
	set_timeout.mockRestore();
	assert.strictEqual(calls, 1);
	await fn.flush();
	await queued;
	assert.strictEqual(calls, 2);
});
