import { test, assert, describe } from 'vitest';

import {
	wait,
	is_promise,
	AsyncSemaphore,
	each_concurrent,
	map_concurrent,
	map_concurrent_settled
} from '#lib/async.ts';
import { assert_rejects } from '#lib/testing.ts';

const make_concurrency_tracker = () => {
	let max = 0;
	let current = 0;
	return {
		enter(): void {
			current++;
			if (current > max) max = current;
		},
		exit(): void {
			current--;
		},
		get max(): number {
			return max;
		}
	};
};

describe('wait', () => {
	test('resolves with no args', async () => {
		await wait();
	});

	test('resolves after approximately the given duration', async () => {
		const start = Date.now();
		await wait(50);
		const elapsed = Date.now() - start;
		assert.isAtLeast(elapsed, 30);
		assert.isBelow(elapsed, 500);
	});
});

describe('is_promise', () => {
	test('actual Promise returns true', () => {
		assert.isTrue(is_promise(Promise.resolve(42)));
		assert.isTrue(is_promise(new Promise(() => {})));
	});

	test('thenable object returns true', () => {
		assert.isTrue(is_promise({ then: () => {} }));
	});

	test('null returns false', () => {
		assert.isFalse(is_promise(null));
	});

	test('undefined returns false', () => {
		assert.isFalse(is_promise(undefined));
	});

	test('number returns false', () => {
		assert.isFalse(is_promise(42));
	});

	test('string returns false', () => {
		assert.isFalse(is_promise('hello'));
	});

	test('plain object returns false', () => {
		assert.isFalse(is_promise({}));
		assert.isFalse(is_promise({ value: 42 }));
	});

	test('object with non-function then returns false', () => {
		assert.isFalse(is_promise({ then: 'not a function' }));
		assert.isFalse(is_promise({ then: 42 }));
		assert.isFalse(is_promise({ then: true }));
	});

	test('boolean returns false', () => {
		assert.isFalse(is_promise(true));
		assert.isFalse(is_promise(false));
	});

	test('array returns false', () => {
		assert.isFalse(is_promise([1, 2, 3]));
	});

	test('function returns false', () => {
		assert.isFalse(is_promise(() => {}));
	});
});

describe('each_concurrent', () => {
	test('processes all items', async () => {
		const processed: Array<number> = [];
		const items = [1, 2, 3, 4, 5];
		await each_concurrent(items, 3, async (x) => {
			processed.push(x);
		});
		assert.deepEqual(
			processed.sort((a, b) => a - b),
			[1, 2, 3, 4, 5]
		);
	});

	test('respects concurrency limit', async () => {
		const tracker = make_concurrency_tracker();
		const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
		await each_concurrent(items, 3, async () => {
			tracker.enter();
			await new Promise((r) => setTimeout(r, 10));
			tracker.exit();
		});
		assert.strictEqual(tracker.max, 3);
	});

	test('handles empty array', async () => {
		const processed: Array<number> = [];
		await each_concurrent([], 3, async (x: number) => {
			processed.push(x);
		});
		assert.deepEqual(processed, []);
	});

	test('handles single item', async () => {
		const processed: Array<number> = [];
		await each_concurrent([42], 3, async (x) => {
			processed.push(x);
		});
		assert.deepEqual(processed, [42]);
	});

	test('fails fast on error', async () => {
		const processed: Array<number> = [];
		try {
			await each_concurrent([1, 2, 3, 4, 5], 2, async (x) => {
				await new Promise((r) => setTimeout(r, 10));
				if (x === 3) throw new Error('test error');
				processed.push(x);
			});
			assert.fail('Expected each_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'test error');
		}
		assert.notInclude(processed, 3); // item 3 threw before pushing
		assert.isBelow(processed.length, 5);
	});

	test('throws on invalid concurrency', async () => {
		const noop = async () => {
			/* noop */
		};
		try {
			await each_concurrent([1], 0, noop);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
		try {
			await each_concurrent([1], -1, noop);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
		try {
			await each_concurrent([1], NaN, noop);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
	});

	test('rejects with abort reason even when items is empty', async () => {
		const controller = new AbortController();
		controller.abort('no work needed');
		try {
			await each_concurrent([], 3, async () => {}, controller.signal);
			assert.fail('Expected to reject');
		} catch (e) {
			assert.strictEqual(e, 'no work needed');
		}
	});

	test('concurrency 1 is sequential', async () => {
		const order: Array<number> = [];
		const items = [30, 10, 20]; // different delays

		await each_concurrent(items, 1, async (delay, index) => {
			await new Promise((r) => setTimeout(r, delay));
			order.push(index);
		});

		// With concurrency 1, should process in input order regardless of delay
		assert.deepEqual(order, [0, 1, 2]);
	});

	test('passes index to callback', async () => {
		const indices: Array<number> = [];
		const items = ['a', 'b', 'c'];
		await each_concurrent(items, 3, async (_, index) => {
			indices.push(index);
		});
		assert.deepEqual(
			indices.sort((a, b) => a - b),
			[0, 1, 2]
		);
	});

	test('high concurrency with fewer items', async () => {
		const processed: Array<number> = [];
		const items = [1, 2, 3];
		await each_concurrent(items, 100, async (x) => {
			processed.push(x);
		});
		assert.deepEqual(
			processed.sort((a, b) => a - b),
			[1, 2, 3]
		);
	});

	test('preserves error object', async () => {
		const custom_error = new Error('custom');
		(custom_error as any).code = 'ENOENT';
		const caught = await each_concurrent([1], 3, async () => {
			throw custom_error;
		}).catch((e: unknown) => e);
		assert.strictEqual(caught, custom_error);
		assert.instanceOf(caught, Error);
		assert.strictEqual(caught.message, 'custom');
		assert.strictEqual((caught as any).code, 'ENOENT');
	});

	test('error on first item', async () => {
		const processed: Array<number> = [];
		try {
			await each_concurrent([1, 2, 3], 1, async (x) => {
				if (x === 1) throw new Error('first item error');
				processed.push(x);
			});
			assert.fail('Expected each_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'first item error');
		}
		// With concurrency 1, should not process any items after the first fails
		assert.deepEqual(processed, []);
	});

	test('error on last item', async () => {
		const processed: Array<number> = [];
		try {
			await each_concurrent([1, 2, 3], 1, async (x) => {
				if (x === 3) throw new Error('last item error');
				processed.push(x);
			});
			assert.fail('Expected each_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'last item error');
		}
		assert.deepEqual(processed, [1, 2]);
	});

	test('handles synchronous throw in async function', async () => {
		try {
			await each_concurrent([1, 2, 3], 3, async (x) => {
				if (x === 2) throw new Error('sync throw');
			});
			assert.fail('Expected each_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'sync throw');
		}
	});

	test('accepts a Set', async () => {
		const processed: Array<number> = [];
		await each_concurrent(new Set([1, 2, 3]), 2, async (x) => {
			processed.push(x);
		});
		assert.deepEqual(
			processed.sort((a, b) => a - b),
			[1, 2, 3]
		);
	});

	test('accepts a Map', async () => {
		const processed: Array<[string, number]> = [];
		await each_concurrent(
			new Map([
				['a', 1],
				['b', 2],
				['c', 3]
			]),
			2,
			async (entry) => {
				processed.push(entry);
			}
		);
		assert.deepEqual(
			processed.sort((a, b) => a[0].localeCompare(b[0])),
			[
				['a', 1],
				['b', 2],
				['c', 3]
			]
		);
	});

	test('accepts a generator', async () => {
		function* gen(): Generator<number> {
			yield 10;
			yield 20;
			yield 30;
		}
		const processed: Array<number> = [];
		await each_concurrent(gen(), 2, async (x) => {
			processed.push(x);
		});
		assert.deepEqual(
			processed.sort((a, b) => a - b),
			[10, 20, 30]
		);
	});

	test('accepts a sync callback', async () => {
		const processed: Array<number> = [];
		await each_concurrent([1, 2, 3], 3, (x) => {
			processed.push(x);
		});
		assert.deepEqual(
			processed.sort((a, b) => a - b),
			[1, 2, 3]
		);
	});

	test('catches sync throw in sync callback', async () => {
		try {
			await each_concurrent([1, 2, 3], 3, (x) => {
				if (x === 2) throw new Error('sync cb throw');
			});
			assert.fail('Expected each_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'sync cb throw');
		}
	});

	test('rejects immediately with already-aborted signal', async () => {
		const controller = new AbortController();
		controller.abort('already aborted');
		const processed: Array<number> = [];
		try {
			await each_concurrent(
				[1, 2, 3],
				3,
				async (x) => {
					processed.push(x);
				},
				controller.signal
			);
			assert.fail('Expected to reject');
		} catch (e) {
			assert.strictEqual(e, 'already aborted');
		}
		assert.deepEqual(processed, []);
	});

	test('aborts mid-flight', async () => {
		const controller = new AbortController();
		const processed: Array<number> = [];
		try {
			await each_concurrent(
				[1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
				1,
				async (x) => {
					await new Promise((r) => setTimeout(r, 10));
					processed.push(x);
					if (x === 3) controller.abort('stop now');
				},
				controller.signal
			);
			assert.fail('Expected to reject');
		} catch (e) {
			assert.strictEqual(e, 'stop now');
		}
		// With concurrency 1, items are sequential: 1, 2, 3 processed, then abort fires
		assert.deepEqual(processed, [1, 2, 3]);
	});
});

describe('map_concurrent', () => {
	test('processes all items', async () => {
		const items = [1, 2, 3, 4, 5];
		const results = await map_concurrent(items, 3, async (x) => x * 2);
		assert.deepEqual(results, [2, 4, 6, 8, 10]);
	});

	test('preserves order with varying delays', async () => {
		const items = [50, 10, 30, 20, 40]; // delays in ms
		const results = await map_concurrent(items, 3, async (delay, index) => {
			await new Promise((r) => setTimeout(r, delay));
			return index;
		});
		// Results should be in original order, not completion order
		assert.deepEqual(results, [0, 1, 2, 3, 4]);
	});

	test('respects concurrency limit', async () => {
		const tracker = make_concurrency_tracker();
		const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
		await map_concurrent(items, 3, async (x) => {
			tracker.enter();
			await new Promise((r) => setTimeout(r, 10));
			tracker.exit();
			return x;
		});
		assert.strictEqual(tracker.max, 3);
	});

	test('handles empty array', async () => {
		const results = await map_concurrent([], 3, async (x: number) => x * 2);
		assert.deepEqual(results, []);
	});

	test('handles single item', async () => {
		const results = await map_concurrent([42], 3, async (x) => x * 2);
		assert.deepEqual(results, [84]);
	});

	test('fails fast on error', async () => {
		const processed: Array<number> = [];
		try {
			await map_concurrent([1, 2, 3, 4, 5], 2, async (x) => {
				await new Promise((r) => setTimeout(r, 10));
				if (x === 3) throw new Error('test error');
				processed.push(x);
				return x;
			});
			assert.fail('Expected map_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'test error');
		}
		assert.notInclude(processed, 3); // item 3 threw before pushing
		assert.isBelow(processed.length, 5);
	});

	test('throws on invalid concurrency', async () => {
		try {
			await map_concurrent([1], 0, async (x) => x);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
		try {
			await map_concurrent([1], -1, async (x) => x);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
		try {
			await map_concurrent([1], NaN, async (x) => x);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
	});

	test('rejects with abort reason even when items is empty', async () => {
		const controller = new AbortController();
		controller.abort('no work needed');
		try {
			await map_concurrent([], 3, async (x: number) => x, controller.signal);
			assert.fail('Expected to reject');
		} catch (e) {
			assert.strictEqual(e, 'no work needed');
		}
	});

	test('concurrency 1 is sequential', async () => {
		const items = [30, 10, 20]; // different delays
		const results = await map_concurrent(items, 1, async (delay, index) => {
			await new Promise((r) => setTimeout(r, delay));
			return index;
		});
		// With concurrency 1, results are in input order regardless of delay
		assert.deepEqual(results, [0, 1, 2]);
	});

	test('passes index to callback', async () => {
		const items = ['a', 'b', 'c'];
		const results = await map_concurrent(items, 3, async (item, index) => `${item}:${index}`);
		assert.deepEqual(results, ['a:0', 'b:1', 'c:2']);
	});

	test('high concurrency with fewer items', async () => {
		const items = [1, 2, 3];
		const results = await map_concurrent(items, 100, async (x) => x * 2);
		assert.deepEqual(results, [2, 4, 6]);
	});

	test('handles undefined results correctly', async () => {
		const results = await map_concurrent([1, 2, 3], 3, async () => undefined);
		assert.deepEqual(results, [undefined, undefined, undefined]);
	});

	test('handles null results correctly', async () => {
		const results = await map_concurrent([1, 2, 3], 3, async () => null);
		assert.deepEqual(results, [null, null, null]);
	});

	test('preserves error object', async () => {
		const custom_error = new Error('custom');
		(custom_error as any).code = 'ENOENT';
		const caught = await map_concurrent([1], 3, async () => {
			throw custom_error;
		}).catch((e: unknown) => e);
		assert.strictEqual(caught, custom_error);
		assert.instanceOf(caught, Error);
		assert.strictEqual(caught.message, 'custom');
		assert.strictEqual((caught as any).code, 'ENOENT');
	});

	test('error on first item', async () => {
		const processed: Array<number> = [];
		try {
			await map_concurrent([1, 2, 3], 1, async (x) => {
				if (x === 1) throw new Error('first item error');
				processed.push(x);
				return x;
			});
			assert.fail('Expected map_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'first item error');
		}
		// With concurrency 1, should not process any items after the first fails
		assert.deepEqual(processed, []);
	});

	test('error on last item', async () => {
		const processed: Array<number> = [];
		try {
			await map_concurrent([1, 2, 3], 1, async (x) => {
				if (x === 3) throw new Error('last item error');
				processed.push(x);
				return x;
			});
			assert.fail('Expected map_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'last item error');
		}
		assert.deepEqual(processed, [1, 2]);
	});

	test('items.length equals concurrency', async () => {
		const tracker = make_concurrency_tracker();
		const items = [1, 2, 3];
		const results = await map_concurrent(items, 3, async (x) => {
			tracker.enter();
			await new Promise((r) => setTimeout(r, 10));
			tracker.exit();
			return x * 2;
		});
		assert.deepEqual(results, [2, 4, 6]);
		assert.strictEqual(tracker.max, 3);
	});

	test('handles synchronous throw in async function', async () => {
		try {
			await map_concurrent([1, 2, 3], 3, async (x) => {
				if (x === 2) {
					// throw rather than returning a rejected promise
					throw new Error('sync throw');
				}
				return x;
			});
			assert.fail('Expected map_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'sync throw');
		}
	});

	test('nested calls', async () => {
		const results = await map_concurrent([1, 2], 2, async (x) => {
			const inner = await map_concurrent([10, 20], 2, async (y) => x * y);
			return inner;
		});
		assert.deepEqual(results, [
			[10, 20],
			[20, 40]
		]);
	});

	test('accepts a Set', async () => {
		const results = await map_concurrent(new Set([1, 2, 3]), 3, async (x) => x * 2);
		assert.deepEqual(results, [2, 4, 6]);
	});

	test('accepts a Map', async () => {
		const results = await map_concurrent(
			new Map([
				['a', 1],
				['b', 2],
				['c', 3]
			]),
			3,
			async ([key, value]) => `${key}=${value}`
		);
		assert.deepEqual(results, ['a=1', 'b=2', 'c=3']);
	});

	test('accepts a generator', async () => {
		function* gen(): Generator<number> {
			yield 10;
			yield 20;
			yield 30;
		}
		const results = await map_concurrent(gen(), 2, async (x) => x * 2);
		assert.deepEqual(results, [20, 40, 60]);
	});

	test('accepts a sync callback', async () => {
		const results = await map_concurrent([1, 2, 3], 3, (x) => x * 2);
		assert.deepEqual(results, [2, 4, 6]);
	});

	test('catches sync throw in sync callback', async () => {
		try {
			await map_concurrent([1, 2, 3], 3, (x) => {
				if (x === 2) throw new Error('sync cb throw');
				return x;
			});
			assert.fail('Expected map_concurrent to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'sync cb throw');
		}
	});

	test('rejects immediately with already-aborted signal', async () => {
		const controller = new AbortController();
		controller.abort('already aborted');
		try {
			await map_concurrent([1, 2, 3], 3, async (x) => x, controller.signal);
			assert.fail('Expected to reject');
		} catch (e) {
			assert.strictEqual(e, 'already aborted');
		}
	});

	test('aborts mid-flight', async () => {
		const controller = new AbortController();
		const processed: Array<number> = [];
		try {
			await map_concurrent(
				[1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
				1,
				async (x) => {
					await new Promise((r) => setTimeout(r, 10));
					processed.push(x);
					if (x === 3) controller.abort('stop now');
					return x;
				},
				controller.signal
			);
			assert.fail('Expected to reject');
		} catch (e) {
			assert.strictEqual(e, 'stop now');
		}
		// With concurrency 1, items are sequential: 1, 2, 3 processed, then abort fires
		assert.deepEqual(processed, [1, 2, 3]);
	});
});

describe('map_concurrent_settled', () => {
	test('collects all results', async () => {
		const items = [1, 2, 3, 4, 5];
		const results = await map_concurrent_settled(items, 3, async (x) => x * 2);
		assert.deepEqual(results, [
			{ status: 'fulfilled', value: 2 },
			{ status: 'fulfilled', value: 4 },
			{ status: 'fulfilled', value: 6 },
			{ status: 'fulfilled', value: 8 },
			{ status: 'fulfilled', value: 10 }
		]);
	});

	test('collects errors without failing', async () => {
		const results = await map_concurrent_settled([1, 2, 3, 4, 5], 2, async (x) => {
			if (x === 2 || x === 4) throw new Error(`error ${x}`);
			return x * 2;
		});

		assert.strictEqual(results.length, 5);
		assert.deepEqual(results[0], { status: 'fulfilled', value: 2 });
		assert.strictEqual(results[1]!.status, 'rejected');
		assert.instanceOf((results[1] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[1] as PromiseRejectedResult).reason.message, 'error 2');
		assert.deepEqual(results[2], { status: 'fulfilled', value: 6 });
		assert.strictEqual(results[3]!.status, 'rejected');
		assert.instanceOf((results[3] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[3] as PromiseRejectedResult).reason.message, 'error 4');
		assert.deepEqual(results[4], { status: 'fulfilled', value: 10 });
	});

	test('preserves order with varying delays', async () => {
		const items = [50, 10, 30, 20, 40];
		const results = await map_concurrent_settled(items, 3, async (delay, index) => {
			await new Promise((r) => setTimeout(r, delay));
			return index;
		});
		assert.deepEqual(results, [
			{ status: 'fulfilled', value: 0 },
			{ status: 'fulfilled', value: 1 },
			{ status: 'fulfilled', value: 2 },
			{ status: 'fulfilled', value: 3 },
			{ status: 'fulfilled', value: 4 }
		]);
	});

	test('handles empty array', async () => {
		const results = await map_concurrent_settled([], 3, async (x: number) => x);
		assert.deepEqual(results, []);
	});

	test('throws on invalid concurrency', async () => {
		try {
			await map_concurrent_settled([1], 0, async (x) => x);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
		try {
			await map_concurrent_settled([1], -1, async (x) => x);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
		try {
			await map_concurrent_settled([1], NaN, async (x) => x);
			assert.fail('Expected to throw');
		} catch (e) {
			assert.instanceOf(e, Error);
			assert.include(e.message, 'concurrency must be at least 1');
		}
	});

	test('all items fail', async () => {
		const results = await map_concurrent_settled([1, 2, 3], 2, async (x) => {
			throw new Error(`error ${x}`);
		});

		assert.strictEqual(results.length, 3);
		for (const [i, r] of results.entries()) {
			assert.strictEqual(r.status, 'rejected');
			assert.instanceOf((r as PromiseRejectedResult).reason, Error);
			assert.strictEqual((r as PromiseRejectedResult).reason.message, `error ${i + 1}`);
		}
	});

	test('preserves error objects', async () => {
		const custom_error = new Error('custom');
		(custom_error as any).code = 'CUSTOM_CODE';

		const results = await map_concurrent_settled([1], 3, async () => {
			throw custom_error;
		});

		assert.strictEqual(results.length, 1);
		assert.strictEqual(results[0]!.status, 'rejected');
		const rejected = results[0] as PromiseRejectedResult;
		assert.strictEqual(rejected.reason, custom_error);
		assert.instanceOf(rejected.reason, Error);
		assert.strictEqual(rejected.reason.message, 'custom');
		assert.strictEqual((rejected.reason as any).code, 'CUSTOM_CODE');
	});

	test('error indices are correct with varying delays', async () => {
		const results = await map_concurrent_settled([1, 2, 3, 4, 5], 5, async (x) => {
			// Items 2 and 4 fail, but 4 completes before 2 due to shorter delay
			if (x === 2) {
				await new Promise((r) => setTimeout(r, 50));
				throw new Error('error 2');
			}
			if (x === 4) {
				await new Promise((r) => setTimeout(r, 10));
				throw new Error('error 4');
			}
			return x;
		});

		assert.strictEqual(results.length, 5);
		// Error indices should reflect original array positions, not completion order
		assert.deepEqual(results[0], { status: 'fulfilled', value: 1 });
		assert.strictEqual(results[1]!.status, 'rejected'); // index 1 = item 2
		assert.strictEqual((results[1] as PromiseRejectedResult).reason.message, 'error 2');
		assert.deepEqual(results[2], { status: 'fulfilled', value: 3 });
		assert.strictEqual(results[3]!.status, 'rejected'); // index 3 = item 4
		assert.strictEqual((results[3] as PromiseRejectedResult).reason.message, 'error 4');
		assert.deepEqual(results[4], { status: 'fulfilled', value: 5 });
	});

	test('respects concurrency limit', async () => {
		const tracker = make_concurrency_tracker();
		await map_concurrent_settled([1, 2, 3, 4, 5, 6], 2, async () => {
			tracker.enter();
			await new Promise((r) => setTimeout(r, 10));
			tracker.exit();
		});
		assert.strictEqual(tracker.max, 2);
	});

	test('single item fails', async () => {
		const results = await map_concurrent_settled([1], 1, async () => {
			throw new Error('single failure');
		});

		assert.strictEqual(results.length, 1);
		assert.strictEqual(results[0]!.status, 'rejected');
		assert.instanceOf((results[0] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[0] as PromiseRejectedResult).reason.message, 'single failure');
	});

	test('first item fails, rest succeed', async () => {
		const results = await map_concurrent_settled([1, 2, 3], 1, async (x) => {
			if (x === 1) throw new Error('first fails');
			return x * 2;
		});

		assert.strictEqual(results.length, 3);
		assert.strictEqual(results[0]!.status, 'rejected');
		assert.instanceOf((results[0] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[0] as PromiseRejectedResult).reason.message, 'first fails');
		assert.deepEqual(results[1], { status: 'fulfilled', value: 4 });
		assert.deepEqual(results[2], { status: 'fulfilled', value: 6 });
	});

	test('last item fails, rest succeed', async () => {
		const results = await map_concurrent_settled([1, 2, 3], 1, async (x) => {
			if (x === 3) throw new Error('last fails');
			return x * 2;
		});

		assert.strictEqual(results.length, 3);
		assert.deepEqual(results[0], { status: 'fulfilled', value: 2 });
		assert.deepEqual(results[1], { status: 'fulfilled', value: 4 });
		assert.strictEqual(results[2]!.status, 'rejected');
		assert.instanceOf((results[2] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[2] as PromiseRejectedResult).reason.message, 'last fails');
	});

	test('distinguishes undefined value from failure', async () => {
		const results = await map_concurrent_settled([1, 2, 3], 3, async (x) => {
			if (x === 1) return undefined;
			if (x === 2) throw new Error('fail');
			return x;
		});

		assert.strictEqual(results.length, 3);
		// undefined return is fulfilled, not rejected
		assert.deepEqual(results[0], { status: 'fulfilled', value: undefined });
		assert.strictEqual(results[1]!.status, 'rejected');
		assert.instanceOf((results[1] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[1] as PromiseRejectedResult).reason.message, 'fail');
		assert.deepEqual(results[2], { status: 'fulfilled', value: 3 });
	});

	test('accepts a Set', async () => {
		const results = await map_concurrent_settled(new Set([1, 2, 3]), 3, async (x) => x * 2);
		assert.deepEqual(results, [
			{ status: 'fulfilled', value: 2 },
			{ status: 'fulfilled', value: 4 },
			{ status: 'fulfilled', value: 6 }
		]);
	});

	test('accepts a Map', async () => {
		const results = await map_concurrent_settled(
			new Map([
				['a', 1],
				['b', 2]
			]),
			2,
			async ([key, value]) => `${key}=${value}`
		);
		assert.deepEqual(results, [
			{ status: 'fulfilled', value: 'a=1' },
			{ status: 'fulfilled', value: 'b=2' }
		]);
	});

	test('accepts a generator', async () => {
		function* gen(): Generator<number> {
			yield 10;
			yield 20;
			yield 30;
		}
		const results = await map_concurrent_settled(gen(), 2, async (x) => x * 2);
		assert.deepEqual(results, [
			{ status: 'fulfilled', value: 20 },
			{ status: 'fulfilled', value: 40 },
			{ status: 'fulfilled', value: 60 }
		]);
	});

	test('accepts a sync callback', async () => {
		const results = await map_concurrent_settled([1, 2, 3], 3, (x) => x * 2);
		assert.deepEqual(results, [
			{ status: 'fulfilled', value: 2 },
			{ status: 'fulfilled', value: 4 },
			{ status: 'fulfilled', value: 6 }
		]);
	});

	test('catches sync throw in sync callback', async () => {
		const results = await map_concurrent_settled([1, 2, 3], 3, (x) => {
			if (x === 2) throw new Error('sync cb throw');
			return x;
		});

		assert.strictEqual(results.length, 3);
		assert.deepEqual(results[0], { status: 'fulfilled', value: 1 });
		assert.strictEqual(results[1]!.status, 'rejected');
		assert.instanceOf((results[1] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[1] as PromiseRejectedResult).reason.message, 'sync cb throw');
		assert.deepEqual(results[2], { status: 'fulfilled', value: 3 });
	});

	test('resolves immediately with already-aborted signal', async () => {
		const controller = new AbortController();
		controller.abort('already aborted');

		const results = await map_concurrent_settled([1, 2, 3], 3, async (x) => x, controller.signal);

		assert.deepEqual(results, []);
	});

	test('abort resolves with partial results', async () => {
		const controller = new AbortController();

		// With concurrency 1, items are sequential: items 1 and 2 complete (fulfilled).
		// Item 3 awaits, then calls controller.abort('stop') — the abort event fires
		// synchronously within that call, settling index 2 as rejected before the fn's
		// return value can be recorded. Items 4-10 are never started.
		const results = await map_concurrent_settled(
			[1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
			1,
			async (x) => {
				await new Promise((r) => setTimeout(r, 10));
				if (x === 3) controller.abort('stop');
				return x;
			},
			controller.signal
		);

		assert.strictEqual(results.length, 3);
		assert.deepEqual(results[0], { status: 'fulfilled', value: 1 });
		assert.deepEqual(results[1], { status: 'fulfilled', value: 2 });
		assert.deepEqual(results[2], { status: 'rejected', reason: 'stop' });
	});

	test('abort preserves completed settlements', async () => {
		const controller = new AbortController();

		const results = await map_concurrent_settled(
			[1, 2, 3, 4, 5],
			1,
			async (x) => {
				if (x === 2) throw new Error('item error');
				await new Promise((r) => setTimeout(r, 5));
				if (x === 4) controller.abort('cancel');
				return x * 10;
			},
			controller.signal
		);

		// Items 1, 2, 3 completed before abort — keep their real settlements
		assert.deepEqual(results[0], { status: 'fulfilled', value: 10 });
		assert.strictEqual(results[1]!.status, 'rejected');
		assert.instanceOf((results[1] as PromiseRejectedResult).reason, Error);
		assert.strictEqual((results[1] as PromiseRejectedResult).reason.message, 'item error');
		assert.deepEqual(results[2], { status: 'fulfilled', value: 30 });
		// Item 4 triggered abort synchronously within its fn — settled as rejected with abort reason
		assert.deepEqual(results[3], { status: 'rejected', reason: 'cancel' });
		// Item 5 was never started
		assert.strictEqual(results.length, 4);
	});

	test('abort settles multiple in-flight items', async () => {
		const controller = new AbortController();

		// With concurrency=2, items 1 and 2 start together.
		// Item 1 finishes first and calls abort; at that moment item 2 is still in-flight.
		// on_abort fires synchronously, settling both unsettled slots as rejected
		// before either fn's .then can record their fulfilled values.
		const results = await map_concurrent_settled(
			[1, 2],
			2,
			async (x) => {
				if (x === 1) {
					await new Promise((r) => setTimeout(r, 10));
					controller.abort('stop');
					return x;
				}
				// item 2 takes longer, still in-flight when abort fires
				await new Promise((r) => setTimeout(r, 100));
				return x;
			},
			controller.signal
		);

		assert.strictEqual(results.length, 2);
		assert.deepEqual(results[0], { status: 'rejected', reason: 'stop' });
		assert.deepEqual(results[1], { status: 'rejected', reason: 'stop' });
	});
});

describe('AsyncSemaphore', () => {
	test('throws on invalid permits', () => {
		assert.throws(() => new AsyncSemaphore(-1), /permits must be >= 0/);
		assert.throws(() => new AsyncSemaphore(NaN), /permits must be >= 0/);
		assert.throws(() => new AsyncSemaphore(-Infinity), /permits must be >= 0/);
	});

	test('acquire resolves immediately when permits available', async () => {
		const sem = new AsyncSemaphore(2);
		await sem.acquire(); // should not block
		await sem.acquire(); // should not block
	});

	test('acquire blocks when no permits available', async () => {
		const sem = new AsyncSemaphore(1);
		await sem.acquire();

		let acquired = false;
		const pending = sem.acquire().then(() => {
			acquired = true;
		});

		// Give microtasks a chance to run
		await new Promise((r) => setTimeout(r, 10));
		assert.isFalse(acquired, 'should be blocked waiting for permit');

		sem.release();
		await pending;
		assert.isTrue(acquired, 'should have acquired after release');
	});

	test('release grants permit to next waiter', async () => {
		const sem = new AsyncSemaphore(1);
		await sem.acquire();

		const order: Array<string> = [];
		const p1 = sem.acquire().then(() => order.push('first'));
		const p2 = sem.acquire().then(() => order.push('second'));

		sem.release(); // grants to first waiter
		await p1;
		sem.release(); // grants to second waiter
		await p2;

		assert.deepEqual(order, ['first', 'second']);
	});

	test('release increments permits when no waiters', async () => {
		const sem = new AsyncSemaphore(1);
		await sem.acquire();
		sem.release();
		// Should be able to acquire again without blocking
		await sem.acquire();
	});

	test('infinity permits never blocks', async () => {
		const sem = new AsyncSemaphore(Infinity);
		// Acquire many times without releasing — should never block
		for (let i = 0; i < 100; i++) {
			await sem.acquire();
		}
	});

	test('zero permits blocks immediately', async () => {
		const sem = new AsyncSemaphore(0);
		let acquired = false;
		const pending = sem.acquire().then(() => {
			acquired = true;
		});

		await new Promise((r) => setTimeout(r, 10));
		assert.isFalse(acquired);

		sem.release();
		await pending;
		assert.isTrue(acquired);
	});

	test('limits concurrency in practice', async () => {
		const sem = new AsyncSemaphore(2);
		const tracker = make_concurrency_tracker();

		const task = async (): Promise<void> => {
			await sem.acquire();
			tracker.enter();
			await new Promise((r) => setTimeout(r, 20));
			tracker.exit();
			sem.release();
		};

		await Promise.all([task(), task(), task(), task(), task()]);

		assert.strictEqual(tracker.max, 2);
	});

	test('FIFO ordering of waiters', async () => {
		const sem = new AsyncSemaphore(0);
		const order: Array<number> = [];

		const p1 = sem.acquire().then(() => order.push(1));
		const p2 = sem.acquire().then(() => order.push(2));
		const p3 = sem.acquire().then(() => order.push(3));

		sem.release();
		await p1;
		sem.release();
		await p2;
		sem.release();
		await p3;

		assert.deepEqual(order, [1, 2, 3]);
	});

	test('multiple releases before acquires', async () => {
		const sem = new AsyncSemaphore(0);
		sem.release();
		sem.release();
		sem.release();

		// Should be able to acquire 3 times without blocking
		await sem.acquire();
		await sem.acquire();
		await sem.acquire();
	});
});

/** Yields each of `values`, then throws if `error` is given, recording that it was closed. */
const create_items = (values: Array<number>, error?: Error) => {
	const state = { closed: false };
	const items = (function* () {
		try {
			yield* values;
			if (error) throw error;
		} finally {
			state.closed = true;
		}
	})();
	return { items, state };
};

describe.each<
	[
		name: string,
		run: (
			items: Iterable<number>,
			concurrency: number,
			fn: (n: number) => Promise<void> | void,
			signal?: AbortSignal
		) => Promise<unknown>
	]
>([
	['each_concurrent', each_concurrent],
	['map_concurrent', map_concurrent],
	['map_concurrent_settled', map_concurrent_settled]
])('%s over a generator', (_name, run) => {
	test.each([1, 2])('rejects when it throws, at a concurrency of %i', async (concurrency) => {
		const { items } = create_items([1, 2, 3], new Error('items broke'));
		await assert_rejects(() => run(items, concurrency, () => wait()), /items broke/);
	});

	test.each(['generator', 'array'])(
		'starts nothing more once `fn` aborts, for a %s',
		async (kind) => {
			const { items: generator, state } = create_items([1, 2, 3]);
			const items = kind === 'array' ? [1, 2, 3] : generator;
			const controller = new AbortController();
			const started: Array<number> = [];
			const running = run(
				items,
				3,
				(n) => {
					started.push(n);
					controller.abort(new Error('stopped'));
				},
				controller.signal
			);
			// the settled one resolves with what it has
			await Promise.allSettled([running]);
			assert.deepStrictEqual(started, [1]);
			assert.strictEqual(state.closed, kind === 'generator');
		}
	);

	test('starts nothing when `items` aborts as it gives its iterator', async () => {
		const controller = new AbortController();
		let calls = 0;
		const items: Iterable<number> = {
			[Symbol.iterator]: () => {
				controller.abort(new Error('stopped'));
				return [1, 2, 3][Symbol.iterator]();
			}
		};
		const running = run(
			items,
			2,
			() => {
				calls++;
			},
			controller.signal
		);
		await Promise.allSettled([running]);
		assert.strictEqual(calls, 0);
	});

	test('starts nothing more once the generator aborts, and closes it', async () => {
		const controller = new AbortController();
		let closed = false;
		const items = (function* () {
			try {
				yield 1;
				controller.abort(new Error('stopped'));
				yield 2;
			} finally {
				closed = true;
			}
		})();
		const started: Array<number> = [];
		await Promise.allSettled([run(items, 3, (n) => void started.push(n), controller.signal)]);
		assert.deepStrictEqual(started, [1]);
		assert.ok(closed);
	});

	test('takes its listener off the signal however it ends', async () => {
		const controller = new AbortController();
		const { signal } = controller;
		let listeners = 0;
		const add = signal.addEventListener.bind(signal);
		const remove = signal.removeEventListener.bind(signal);
		signal.addEventListener = (...args: Parameters<typeof add>) => {
			listeners++;
			add(...args);
		};
		signal.removeEventListener = (...args: Parameters<typeof remove>) => {
			listeners--;
			remove(...args);
		};
		await run([1, 2], 1, () => {}, signal);
		assert.strictEqual(listeners, 0);
		await Promise.allSettled([run(create_items([1], new Error('a')).items, 1, () => {}, signal)]);
		assert.strictEqual(listeners, 0);
		const aborted = run([1], 1, () => wait(), signal);
		assert.strictEqual(listeners, 1);
		controller.abort(new Error('stopped'));
		await Promise.allSettled([aborted]);
		assert.strictEqual(listeners, 0);
	});
});

test('map_concurrent closes a generator it stops taking from after a failure', async () => {
	const { items, state } = create_items([1, 2, 3]);
	await assert_rejects(
		() =>
			map_concurrent(items, 1, () => {
				throw new Error('fn broke');
			}),
		/fn broke/
	);
	assert.ok(state.closed);
});
