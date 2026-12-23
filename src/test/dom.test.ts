import { describe, test, assert, vi, afterEach } from 'vitest';

import {
	handle_target_value,
	inside_editable,
	is_editable,
	is_iframed,
	is_interactive,
	is_key_composing,
	swallow
} from '#lib/dom.ts';

/** An element as these helpers read one, with `contentEditable` as a browser reflects it. */
const el = (
	tagName: string,
	attributes: Record<string, string> = {},
	contentEditable = 'inherit'
) => ({
	tagName,
	type: attributes.type,
	contentEditable,
	hasAttribute: (name: string) => name in attributes,
	getAttribute: (name: string) => attributes[name] ?? null
});

const element_cases: Array<
	[label: string, element: unknown, editable: boolean, interactive: boolean]
> = [
	['nothing', null, false, false],
	['a div', el('DIV'), false, false],
	['a text input', el('INPUT', { type: 'text' }), true, true],
	['a checkbox', el('INPUT', { type: 'checkbox' }), true, true],
	['a hidden input', el('INPUT', { type: 'hidden' }), false, false],
	['a textarea', el('TEXTAREA'), true, true],
	['a contenteditable div', el('DIV', {}, 'true'), true, true],
	['an empty contenteditable', el('DIV', {}, ''), true, true],
	['a plaintext-only contenteditable', el('DIV', {}, 'plaintext-only'), true, true],
	['a contenteditable turned off', el('DIV', {}, 'false'), false, false],
	...['BUTTON', 'SELECT', 'A', 'AUDIO', 'VIDEO'].map((tag): [string, unknown, boolean, boolean] => [
		tag,
		el(tag),
		false,
		true
	]),
	...['button', 'link', 'menuitem', 'option', 'switch', 'tab'].map(
		(role): [string, unknown, boolean, boolean] => [
			`the ${role} role`,
			el('DIV', { role }),
			false,
			true
		]
	),
	['another role', el('DIV', { role: 'note' }), false, false],
	['a tabindex', el('DIV', { tabindex: '0' }), false, true],
	['a tabindex of -1', el('DIV', { tabindex: '-1' }), false, false],
	['a draggable', el('DIV', { draggable: 'true' }), false, true],
	['a draggable turned off', el('DIV', { draggable: 'false' }), false, false]
];

test.each(element_cases)(
	'`is_editable` and `is_interactive` for %s',
	(_label, element, editable, interactive) => {
		assert.strictEqual(is_editable(element), editable);
		assert.strictEqual(is_interactive(element), interactive);
	}
);

describe('inside_editable', () => {
	const cases: Array<[label: string, found: { contentEditable: string } | null, boolean]> = [
		['no `contenteditable` above', null, false],
		['the nearest one on', { contentEditable: 'true' }, true],
		['the nearest one plaintext-only', { contentEditable: 'plaintext-only' }, true],
		['the nearest one off', { contentEditable: 'false' }, false]
	];
	test.each(cases)('%s', (_label, found, expected) => {
		const closest = vi.fn(() => found);
		assert.strictEqual(inside_editable({ closest } as unknown as Element), expected);
		assert.deepStrictEqual(closest.mock.calls, [['[contenteditable]']] as Array<any>);
	});
});

/** An event that records which of its methods were called. */
const create_event = () => {
	const calls: Array<string> = [];
	return {
		calls,
		target: { value: 'typed' },
		preventDefault: () => void calls.push('prevent'),
		stopPropagation: () => void calls.push('stop'),
		stopImmediatePropagation: () => void calls.push('stop_immediate')
	};
};

describe('swallow', () => {
	const cases: Array<[args: [immediate?: boolean, prevent?: boolean], calls: Array<string>]> = [
		[[], ['prevent', 'stop_immediate']],
		[[false], ['prevent', 'stop']],
		[[true, false], ['stop_immediate']],
		[[false, false], ['stop']]
	];
	test.each(cases)('with %j', (args, calls) => {
		const event = create_event();
		assert.strictEqual(swallow(event, ...args), event);
		assert.deepStrictEqual(event.calls, calls);
	});
});

test('`handle_target_value` calls back with the value, swallowing the event unless told not to', () => {
	const cb = vi.fn();
	const swallowed = create_event();
	handle_target_value(cb)(swallowed);
	const left = create_event();
	handle_target_value(cb, false)(left);
	assert.deepStrictEqual(cb.mock.calls, [
		['typed', swallowed],
		['typed', left]
	]);
	assert.deepStrictEqual(swallowed.calls, ['prevent', 'stop_immediate']);
	assert.deepStrictEqual(left.calls, []);
});

describe('is_iframed', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	test('is false where there is no `window`', () => {
		assert.strictEqual(is_iframed(), false);
	});

	test('compares the window with the top one', () => {
		const top = {};
		vi.stubGlobal('window', { self: top, top });
		assert.strictEqual(is_iframed(), false);
		vi.stubGlobal('window', { self: {}, top });
		assert.strictEqual(is_iframed(), true);
	});

	test('is true when reading the top window throws', () => {
		vi.stubGlobal('window', {
			self: {},
			get top() {
				throw new Error('cross-origin');
			}
		});
		assert.strictEqual(is_iframed(), true);
	});
});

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
