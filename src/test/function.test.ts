import { test, assert } from 'vitest';

import { identity, noop, noop_async, resolved, unthunk } from '#lib/function.ts';

test('`unthunk` calls a function and returns anything else', () => {
	assert.strictEqual(
		unthunk(() => 1),
		1
	);
	assert.strictEqual(unthunk(1), 1);
	assert.strictEqual(unthunk(null), null);
});

test('the placeholders do nothing', async () => {
	assert.strictEqual(noop(1), undefined);
	assert.strictEqual(noop_async(1), resolved);
	await resolved;
	assert.strictEqual(identity(resolved), resolved);
});
