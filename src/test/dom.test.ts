import { describe, test, assert } from 'vitest';

import { is_key_composing } from '#lib/dom.ts';

describe('is_key_composing', () => {
	const cases: Array<
		[label: string, keys: Partial<Parameters<typeof is_key_composing>[0]>, expected: boolean]
	> = [
		['isComposing', { isComposing: true }, true],
		['the Process key', { key: 'Process' }, true],
		['key code 229 alone', { keyCode: 229 }, true],
		['a plain Enter', { keyCode: 13 }, false],
		['an event with no key code', {}, false]
	];
	test.each(cases)('%s', (_label, keys, expected) => {
		assert.strictEqual(is_key_composing({ isComposing: false, key: 'Enter', ...keys }), expected);
	});
});
