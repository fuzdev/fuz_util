import { test, assert, describe, vi, beforeEach, afterEach } from 'vitest';

import { debounce } from '#lib/debounce.ts';
import { wait } from '#lib/async.ts';
import { assert_rejects } from '#lib/testing.ts';

describe('debounce', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	test('runs once calls have stopped for `delay`, with the last arguments', async () => {
		const cb = vi.fn<(name: string) => void>();
		const fn = debounce(cb, { delay: 10 });
		const first = fn('a');
		await vi.advanceTimersByTimeAsync(9);
		assert.strictEqual(fn('b'), first); // restarts the wait
		await vi.advanceTimersByTimeAsync(9);
		assert.deepStrictEqual(cb.mock.calls, []);
		await vi.advanceTimersByTimeAsync(1);
		assert.deepStrictEqual(cb.mock.calls, [['b']]);
		await first;

		const second = fn('c');
		assert.notStrictEqual(second, first);
		await vi.advanceTimersByTimeAsync(10);
		await second;
		assert.deepStrictEqual(cb.mock.calls, [['b'], ['c']]);
	});

	test('waits out a `delay` longer than a timer can', async () => {
		const max_timer = 2 ** 31 - 1;
		const cb = vi.fn<() => void>();
		const fn = debounce(cb, { delay: max_timer + 10 });
		void fn();
		await vi.advanceTimersByTimeAsync(max_timer + 9);
		assert.strictEqual(cb.mock.calls.length, 0);
		await vi.advanceTimersByTimeAsync(1);
		assert.strictEqual(cb.mock.calls.length, 1);

		// past the first timer, a call, `cancel`, and `flush` still clear the one that waits
		void fn();
		await vi.advanceTimersByTimeAsync(max_timer + 5);
		void fn();
		await vi.advanceTimersByTimeAsync(max_timer + 5);
		fn.cancel();
		assert.strictEqual(vi.getTimerCount(), 0);
		void fn();
		await vi.advanceTimersByTimeAsync(max_timer + 5);
		await fn.flush();
		assert.strictEqual(vi.getTimerCount(), 0);
		assert.strictEqual(cb.mock.calls.length, 2);
	});

	test('a `delay` of `Infinity` runs only on `flush`', async () => {
		const cb = vi.fn<() => void>();
		const fn = debounce(cb, { delay: Infinity });
		void fn();
		await vi.advanceTimersByTimeAsync(2 ** 32);
		assert.strictEqual(cb.mock.calls.length, 0);
		await fn.flush();
		assert.strictEqual(cb.mock.calls.length, 1);
		assert.strictEqual(vi.getTimerCount(), 0);
	});

	test('settles as `cb` does, and later calls run after a rejection', async () => {
		const outcomes = [() => Promise.reject(new Error('broke')), () => wait(5)];
		const fn = debounce(() => outcomes.shift()!(), { delay: 10 });
		const rejected = assert_rejects(() => fn(), /broke/);
		await vi.advanceTimersByTimeAsync(10);
		await rejected;

		let settled = false;
		void fn().then(() => (settled = true));
		await vi.advanceTimersByTimeAsync(10); // `cb` is running
		assert.strictEqual(settled, false);
		await vi.advanceTimersByTimeAsync(5);
		assert.strictEqual(settled, true);
	});

	test('rejects when `cb` throws before returning', async () => {
		const fn = debounce(
			() => {
				throw new Error('sync');
			},
			{ delay: 10 }
		);
		const rejected = assert_rejects(() => fn(), /sync/);
		await vi.advanceTimersByTimeAsync(10);
		await rejected;
	});

	test('a call made while `cb` runs starts a wait of its own, and can overlap it', async () => {
		const log: Array<string> = [];
		const fn = debounce(
			async (name: string) => {
				log.push(name + '_run');
				await wait(100);
				log.push(name + '_done');
			},
			{ delay: 10 }
		);
		const first = fn('a');
		await vi.advanceTimersByTimeAsync(10);
		const second = fn('b');
		assert.notStrictEqual(second, first);
		await vi.advanceTimersByTimeAsync(110);
		assert.deepStrictEqual(log, ['a_run', 'b_run', 'a_done', 'b_done']);
	});

	test('`cancel` drops the waiting call and resolves its promise', async () => {
		const cb = vi.fn();
		const fn = debounce(cb, { delay: 10 });
		fn.cancel(); // nothing waits
		const cancelled = fn();
		fn.cancel();
		await cancelled;
		assert.notStrictEqual(fn(), cancelled);
		fn.cancel();
		await vi.advanceTimersByTimeAsync(100);
		assert.deepStrictEqual(cb.mock.calls, []);

		void fn();
		await vi.advanceTimersByTimeAsync(10);
		assert.strictEqual(cb.mock.calls.length, 1);
	});

	test('`flush` starts the waiting call at once, and only once', async () => {
		const cb = vi.fn<(name: string) => void>();
		const fn = debounce(cb, { delay: 10 });
		await fn.flush(); // nothing waits
		assert.deepStrictEqual(cb.mock.calls, []);

		void fn('a');
		const waiting = fn('b');
		const flushed = fn.flush();
		assert.deepStrictEqual(cb.mock.calls, [['b']]); // before anything is awaited
		assert.strictEqual(flushed, waiting);
		await flushed;
		await vi.advanceTimersByTimeAsync(100);
		assert.deepStrictEqual(cb.mock.calls, [['b']]);

		void fn('c'); // waits as before
		await vi.advanceTimersByTimeAsync(9);
		assert.strictEqual(cb.mock.calls.length, 1);
		await vi.advanceTimersByTimeAsync(1);
		assert.deepStrictEqual(cb.mock.calls, [['b'], ['c']]);
	});

	test('`flush` settles as `cb` does', async () => {
		const fn = debounce(() => Promise.reject(new Error('broke')), { delay: 10 });
		void fn().catch(() => {});
		await assert_rejects(() => fn.flush(), /broke/);
	});
});
