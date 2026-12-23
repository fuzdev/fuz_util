import { test, assert, describe } from 'vitest';

import { assert_property, assert_rejects } from '#lib/testing.ts';

describe('assert_property', () => {
	type Shape =
		| { kind: 'circle'; radius: number }
		| { kind: 'square'; side: number }
		| { kind: 'triangle'; base: number; height: number };

	// wrapper keeps the wide union type — direct literal assignment narrows locally
	const make_shape = (s: Shape): Shape => s;

	test('narrows a discriminated union by literal kind', () => {
		const shape = make_shape({ kind: 'circle', radius: 5 });
		assert_property(shape, 'kind', 'circle');
		// type-level: `radius` is now accessible without cast
		assert.strictEqual(shape.radius, 5);
	});

	test('works with `ok` discriminator', () => {
		type Result = { ok: true; value: number } | { ok: false; message: string };
		const result: Result = { ok: true, value: 42 };
		assert_property(result, 'ok', true);
		assert.strictEqual(result.value, 42);
	});

	test('works with non-`kind` discriminator key', () => {
		type Event = { type: 'click'; x: number } | { type: 'key'; code: string };
		const event: Event = { type: 'key', code: 'Enter' };
		assert_property(event, 'type', 'key');
		assert.strictEqual(event.code, 'Enter');
	});

	test('throws when property value does not match', () => {
		const shape = make_shape({ kind: 'circle', radius: 5 });
		assert.throws(() => assert_property(shape, 'kind', 'square'));
	});

	test('throws message identifies the mismatch', () => {
		const shape = make_shape({ kind: 'circle', radius: 5 });
		try {
			assert_property(shape, 'kind', 'square');
			assert.fail('Expected assert_property to throw');
		} catch (err) {
			assert(err instanceof Error);
			// strictEqual failures include both values in the message
			assert.ok(err.message.includes('circle') || err.message.includes('square'));
		}
	});
});

describe('assert_rejects', () => {
	test('catches and returns the error', async () => {
		const err = await assert_rejects(async () => {
			throw new Error('test error');
		});
		assert.instanceOf(err, Error);
		assert.strictEqual(err.message, 'test error');
	});

	test('matches message against pattern', async () => {
		const err = await assert_rejects(async () => {
			throw new Error('something went wrong');
		}, /went wrong/);
		assert.strictEqual(err.message, 'something went wrong');
	});

	test('fails when pattern does not match', async () => {
		try {
			await assert_rejects(async () => {
				throw new Error('actual message');
			}, /expected pattern/);
			assert.fail('Expected assert_rejects to fail');
		} catch (err) {
			assert(err instanceof Error);
			// the error is from assert.match failing
			assert.ok(err.message.length > 0);
		}
	});

	test('fails when fn does not throw', async () => {
		try {
			await assert_rejects(async () => 'no throw');
			assert.fail('Expected assert_rejects to fail');
		} catch (err) {
			assert(err instanceof Error);
			assert.ok(err.message.includes('Expected to throw'));
		}
	});

	test('fails when thrown value is not an Error', async () => {
		try {
			await assert_rejects(async () => {
				throw 'string error'; // eslint-disable-line @typescript-eslint/only-throw-error
			});
			assert.fail('Expected assert_rejects to fail');
		} catch (err) {
			assert(err instanceof Error);
			assert.ok(err.message.includes('Error'));
		}
	});

	test('works without pattern argument', async () => {
		const err = await assert_rejects(async () => {
			throw new Error('any message');
		});
		assert.strictEqual(err.message, 'any message');
	});

	test('handles synchronous throws in async function', async () => {
		const err = await assert_rejects(() => {
			throw new Error('sync throw');
		});
		assert.strictEqual(err.message, 'sync throw');
	});
});
