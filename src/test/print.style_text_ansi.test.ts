import { describe, test, assert } from 'vitest';
import { styleText } from 'node:util';

import { style_text_ansi, type StyleName } from '#lib/print.ts';

// every `StyleName`, so a name missing from the table fails here
const STYLE_NAMES: Array<StyleName> = [
	'blue',
	'cyan',
	'gray',
	'green',
	'magenta',
	'red',
	'white',
	'yellow'
];

// the default foreground, which every style closes with
const CLOSE = '\u001b[39m';

// texts with the close code at each position Node's re-open treats apart
const TEXTS = [
	'',
	'a',
	'héllo wörld 🞩',
	CLOSE,
	`a${CLOSE}`,
	`${CLOSE}a`,
	`a${CLOSE}b`,
	`a${CLOSE}${CLOSE}`,
	`${CLOSE}${CLOSE}`,
	`a${CLOSE}b${CLOSE}c`,
	'\u001b[0m reset and \u001b[49m background closes stay'
];

const node_style = (format: StyleName, text: string): string =>
	styleText(format, text, { validateStream: false });

describe('style_text_ansi', () => {
	test("writes Node's bytes for every style over every text", () => {
		for (const format of STYLE_NAMES) {
			for (const text of TEXTS) {
				assert.strictEqual(
					style_text_ansi(format, text),
					node_style(format, text),
					`${format} ${JSON.stringify(text)}`
				);
			}
		}
	});

	test("writes Node's bytes for every nested pair", () => {
		for (const outer of STYLE_NAMES) {
			for (const inner of STYLE_NAMES) {
				const message = `${outer}(${inner})`;
				for (const [ours, theirs] of [
					[
						style_text_ansi(outer, 'a' + style_text_ansi(inner, 'b') + 'c'),
						node_style(outer, 'a' + node_style(inner, 'b') + 'c')
					],
					[
						style_text_ansi(outer, 'a' + style_text_ansi(inner, 'b')),
						node_style(outer, 'a' + node_style(inner, 'b'))
					],
					[
						style_text_ansi(outer, style_text_ansi(inner, 'b') + 'c'),
						node_style(outer, node_style(inner, 'b') + 'c')
					],
					[
						style_text_ansi(outer, style_text_ansi(inner, 'b')),
						node_style(outer, node_style(inner, 'b'))
					]
				] as const) {
					assert.strictEqual(ours, theirs, message);
				}
			}
		}
	});

	test("writes Node's bytes three levels deep", () => {
		for (const [a, b, c] of [
			['red', 'cyan', 'green'],
			['gray', 'gray', 'gray'],
			['yellow', 'blue', 'yellow']
		] as const) {
			assert.strictEqual(
				style_text_ansi(a, 'x' + style_text_ansi(b, 'y' + style_text_ansi(c, 'z') + 'y') + 'x'),
				node_style(a, 'x' + node_style(b, 'y' + node_style(c, 'z') + 'y') + 'x')
			);
		}
	});

	test('re-opens an outer style after a nested one', () => {
		assert.strictEqual(
			style_text_ansi('red', 'a' + style_text_ansi('cyan', 'b') + 'c'),
			'\u001b[31ma\u001b[36mb\u001b[31mc\u001b[39m'
		);
	});

	test('refuses a name outside `StyleName`', () => {
		for (const name of ['bold', 'dim', 'constructor', 'toString', '__proto__']) {
			assert.throws(() => style_text_ansi(name as StyleName, 'a'), `Unknown style: '${name}'`);
		}
	});
});
