import { describe, test, assert } from 'vitest';
import { styleText } from 'node:util';

import { style_text_ansi, type StyleName } from '#lib/print.ts';

// every `StyleName`, so a name missing from the table fails here
const STYLE_NAMES: Array<StyleName> = [
	'blue',
	'bold',
	'cyan',
	'dim',
	'gray',
	'green',
	'magenta',
	'red',
	'white',
	'yellow'
];

// the default foreground, which every color closes with
const CLOSE = '\u001b[39m';
// normal intensity, which `bold` and `dim` close with
const CLOSE_INTENSITY = '\u001b[22m';

// texts with each close code at each position Node's re-open treats apart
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
	CLOSE_INTENSITY,
	`a${CLOSE_INTENSITY}b`,
	`a${CLOSE_INTENSITY}${CLOSE_INTENSITY}`,
	`${CLOSE_INTENSITY}${CLOSE_INTENSITY}`,
	`a${CLOSE_INTENSITY}b${CLOSE}c${CLOSE_INTENSITY}`,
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
			['yellow', 'blue', 'yellow'],
			['bold', 'red', 'dim'],
			['dim', 'bold', 'cyan']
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

	// the bytes in this test and the three after it are Node's `styleText` output, written out so
	// they hold without Node
	test('writes SGR 1 and 2 for `bold` and `dim`, closed by SGR 22', () => {
		assert.strictEqual(style_text_ansi('bold', 'a'), '\u001b[1ma\u001b[22m');
		assert.strictEqual(style_text_ansi('dim', 'a'), '\u001b[2ma\u001b[22m');
		assert.strictEqual(style_text_ansi('bold', ''), '\u001b[1m\u001b[22m');
		assert.strictEqual(style_text_ansi('dim', ''), '\u001b[2m\u001b[22m');
	});

	test('re-opens an outer intensity after its shared close, keeping the close', () => {
		assert.strictEqual(
			style_text_ansi('bold', 'a' + style_text_ansi('dim', 'b') + 'c'),
			'\u001b[1ma\u001b[2mb\u001b[22m\u001b[1mc\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('dim', 'a' + style_text_ansi('bold', 'b') + 'c'),
			'\u001b[2ma\u001b[1mb\u001b[22m\u001b[2mc\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('bold', 'a' + style_text_ansi('bold', 'b') + 'c'),
			'\u001b[1ma\u001b[1mb\u001b[22m\u001b[1mc\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('bold', `a${CLOSE_INTENSITY}b${CLOSE_INTENSITY}`),
			'\u001b[1ma\u001b[22m\u001b[1mb\u001b[22m\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('bold', `${CLOSE_INTENSITY}${CLOSE_INTENSITY}`),
			'\u001b[1m\u001b[22m\u001b[1m\u001b[22m\u001b[22m'
		);
	});

	test('re-opens nothing after a trailing nested intensity close', () => {
		assert.strictEqual(
			style_text_ansi('bold', 'a' + style_text_ansi('dim', 'b')),
			'\u001b[1ma\u001b[2mb\u001b[22m\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('dim', 'a' + style_text_ansi('bold', 'b')),
			'\u001b[2ma\u001b[1mb\u001b[22m\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('bold', style_text_ansi('dim', 'b')),
			'\u001b[1m\u001b[2mb\u001b[22m\u001b[22m'
		);
	});

	test('re-opens only after a close of its own kind', () => {
		assert.strictEqual(
			style_text_ansi('red', 'a' + style_text_ansi('bold', 'b') + 'c'),
			'\u001b[31ma\u001b[1mb\u001b[22mc\u001b[39m'
		);
		assert.strictEqual(
			style_text_ansi('bold', 'a' + style_text_ansi('red', 'b') + 'c'),
			'\u001b[1ma\u001b[31mb\u001b[39mc\u001b[22m'
		);
		assert.strictEqual(
			style_text_ansi('red', 'a' + style_text_ansi('bold', 'b')),
			'\u001b[31ma\u001b[1mb\u001b[22m\u001b[39m'
		);
		assert.strictEqual(
			style_text_ansi('bold', 'a' + style_text_ansi('red', 'b')),
			'\u001b[1ma\u001b[31mb\u001b[39m\u001b[22m'
		);
		assert.strictEqual(style_text_ansi('bold', `a${CLOSE}b`), '\u001b[1ma\u001b[39mb\u001b[22m');
		assert.strictEqual(
			style_text_ansi('red', `a${CLOSE_INTENSITY}b`),
			'\u001b[31ma\u001b[22mb\u001b[39m'
		);
		assert.strictEqual(
			style_text_ansi(
				'bold',
				'a' + style_text_ansi('red', 'b' + style_text_ansi('dim', 'c') + 'd') + 'e'
			),
			'\u001b[1ma\u001b[31mb\u001b[2mc\u001b[22m\u001b[1md\u001b[39me\u001b[22m'
		);
	});

	test('refuses a name outside `StyleName`', () => {
		for (const name of ['italic', 'underline', 'constructor', 'toString', '__proto__']) {
			assert.throws(() => style_text_ansi(name as StyleName, 'a'), `Unknown style: '${name}'`);
		}
	});
});
