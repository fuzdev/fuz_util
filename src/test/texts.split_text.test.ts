import { describe, test, assert } from 'vitest';

import { split_text } from '#lib/texts.ts';

describe('split_text', () => {
	test('splits the text around one slot', () => {
		assert.deepEqual(
			split_text(({ module }: { module: string }) => `from ${module}`, ['module']),
			[{ text: 'from ' }, { slot: 'module' }]
		);
	});

	test('returns the slots in the order the text puts them', () => {
		assert.deepEqual(
			split_text(({ a, b }: { a: string; b: string }) => `${b} then ${a}.`, ['a', 'b']),
			[{ slot: 'b' }, { text: ' then ' }, { slot: 'a' }, { text: '.' }]
		);
	});

	test('adjacent slots have no empty text between them', () => {
		assert.deepEqual(
			split_text(({ a, b }: { a: string; b: string }) => a + b, ['a', 'b']),
			[{ slot: 'a' }, { slot: 'b' }]
		);
	});

	test('a text with no slot comes back as one piece', () => {
		assert.deepEqual(
			split_text((_: { a: string }) => 'nothing here', ['a']),
			[{ text: 'nothing here' }]
		);
	});

	test('a slot the text repeats comes back each time', () => {
		assert.deepEqual(
			split_text(({ a }: { a: string }) => `${a} and ${a}`, ['a']),
			[{ slot: 'a' }, { text: ' and ' }, { slot: 'a' }]
		);
	});

	test('a slot whose marker the text alters is left out', () => {
		const pieces = split_text(({ a }: { a: string }) => `x ${a.toUpperCase()} y`, ['a']);
		assert.ok(pieces.every((piece) => piece.slot === undefined));
	});
});
