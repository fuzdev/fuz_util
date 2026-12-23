import { test, assert } from 'vitest';

import { escape_regexp, reset_regexp } from '#lib/regexp.ts';

test('`escape_regexp` makes every special character literal', () => {
	const special = '.*+?^${}()|[]\\';
	assert.ok(new RegExp(`^${escape_regexp(special)}$`).test(special));
	assert.strictEqual(escape_regexp('a-b c'), 'a-b c');
	assert.ok(!new RegExp(escape_regexp('a.c')).test('abc'));
});

test.each(['g', 'y'])('`reset_regexp` starts a regexp with the `%s` flag over', (flag) => {
	const regexp = new RegExp('a', flag);
	assert.ok(regexp.test('a'));
	assert.strictEqual(regexp.lastIndex, 1);
	assert.strictEqual(reset_regexp(regexp), regexp);
	assert.ok(regexp.test('a'));
});
