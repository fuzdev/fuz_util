import { describe, test, assert } from 'vitest';

import { NOT_OK, OK, ResultError, unwrap, unwrap_error, type Result } from '#lib/result.ts';

type Fetched = Result<{ value: number }, { message?: string; status: number }>;
const ok = (): Fetched => ({ ok: true, value: 1 });
const failed = (message?: string): Fetched => ({ ok: false, status: 404, message });

const thrown_by = (fn: () => unknown): Error => {
	try {
		fn();
	} catch (error) {
		assert.instanceOf(error, Error);
		return error;
	}
	assert.fail('nothing was thrown');
};

test('`OK` and `NOT_OK` are frozen results', () => {
	assert.deepStrictEqual(OK, { ok: true });
	assert.deepStrictEqual(NOT_OK, { ok: false });
	assert.ok(Object.isFrozen(OK) && Object.isFrozen(NOT_OK));
});

describe('unwrap', () => {
	test('returns the value of an ok result', () => {
		assert.strictEqual(unwrap(ok()), 1);
	});

	const cases: Array<[label: string, own?: string, message?: string, expected?: string]> = [
		['the `message` argument first', 'own', 'given', 'given'],
		["then the result's", 'own', undefined, 'own'],
		['then the default', undefined, undefined, ResultError.DEFAULT_MESSAGE]
	];
	test.each(cases)('throws with %s', (_label, own, message, expected) => {
		const result = failed(own);
		const error = thrown_by(() => unwrap(result, message));
		assert.instanceOf(error, ResultError);
		assert.strictEqual(error.message, expected);
		assert.strictEqual<unknown>(error.result, result);
	});
});

describe('unwrap_error', () => {
	test('returns the whole failed result', () => {
		const result = failed('gone');
		assert.strictEqual(unwrap_error(result), result);
	});

	test('throws for an ok result', () => {
		assert.throws(() => unwrap_error(ok()), 'Failed to unwrap result error');
		assert.throws(() => unwrap_error(ok(), 'given'), 'given');
	});
});
