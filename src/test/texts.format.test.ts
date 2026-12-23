import { describe, assert, test } from 'vitest';

import {
	create_text_definers,
	create_texts,
	define_texts,
	format_count,
	format_text,
	interpolate,
	is_text_set,
	select_plural,
	split_text,
	TEXT_CONTEXT_EN,
	type TextContext
} from '#lib/texts.ts';

const { define_texts: define_texts_es } = create_text_definers<'es' | 'ht'>();

const texts = define_texts_es({
	members: { en: 'Members', es: 'Integrantes' },
	joined: { en: 'Joined {date}', es: 'Se unió el {date}', draft: ['es'] },
	untranslated: { en: 'Only English' },
	member_count: {
		en: { one: '{count} member', other: '{count} members' },
		es: { one: '{count} integrante', other: '{count} integrantes' }
	},
	files_left: {
		en: { one: '{count} file left in {place}', other: '{count} files left in {place}' }
	}
});

const EN: TextContext = TEXT_CONTEXT_EN;
const ES: TextContext = { locale: 'es', intl_tag: 'es' };
const HT: TextContext = { locale: 'ht', intl_tag: null };

describe('format_text', () => {
	test("a locale's own wording", () => {
		assert.strictEqual(format_text(texts.members, ES), 'Integrantes');
		assert.strictEqual(format_text(texts.members, EN), 'Members');
	});

	test('a missing translation falls back to English', () => {
		assert.strictEqual(format_text(texts.untranslated, ES), 'Only English');
		assert.strictEqual(format_text(texts.members, HT), 'Members');
	});

	test.each(['constructor', 'toString', 'draft'])(
		'a locale named %s, which is no language, falls back to English',
		(locale) => {
			const context: TextContext = { locale, intl_tag: 'en' };
			assert.strictEqual(format_text(texts.members, context), 'Members');
			assert.strictEqual(format_text(texts.joined, context, { date: 'May 3' }), 'Joined May 3');
		}
	);

	test('placeholders substitute', () => {
		assert.strictEqual(format_text(texts.joined, ES, { date: 'mayo' }), 'Se unió el mayo');
	});

	test("plurals select by the wording's language", () => {
		assert.strictEqual(format_text(texts.member_count, EN, { count: 1 }), '1 member');
		assert.strictEqual(format_text(texts.member_count, EN, { count: 0 }), '0 members');
		assert.strictEqual(format_text(texts.member_count, ES, { count: 1 }), '1 integrante');
		assert.strictEqual(format_text(texts.member_count, ES, { count: 3 }), '3 integrantes');
	});

	test('a plural falling back to English takes the English rule and digits', () => {
		assert.strictEqual(
			format_text(texts.files_left, ES, { count: 1, place: 'X' }),
			'1 file left in X'
		);
		assert.strictEqual(
			format_text(texts.files_left, HT, { count: 1000, place: 'X' }),
			'1,000 files left in X'
		);
	});

	test('a category the forms leave out takes `other`', () => {
		// Spanish's `many` (1000000) isn't written, so `other` stands in
		assert.strictEqual(select_plural('es', 1000000), 'many');
		assert.strictEqual(
			format_text(texts.member_count, ES, { count: 1000000 }),
			'1.000.000 integrantes'
		);
	});

	test('inherited values are kept beside a numeric `count`', () => {
		class Params {
			#place = 'X';
			#count = 1000;
			get place(): string {
				return this.#place;
			}
			get count(): number {
				return this.#count;
			}
		}
		assert.strictEqual(
			format_text(texts.files_left, EN, new Params() as never),
			'1,000 files left in X'
		);
	});

	test('a transform rewrites the wording before its values go in', () => {
		const text = format_text(
			texts.joined,
			{ ...EN, transform: (t) => `[${t}]` },
			{ date: 'May 3' }
		);
		assert.strictEqual(text, '[Joined May 3]');
	});
});

describe('select_plural', () => {
	test('a locale with no Intl data takes `other` for every count', () => {
		assert.strictEqual(select_plural(null, 1), 'other');
	});
});

describe('plural translation of a string English', () => {
	test('a language inflects a `{count}` English leaves alone', () => {
		const set = define_texts_es({
			active: { en: '{count} active', es: { one: '{count} activa', other: '{count} activas' } }
		});
		const t = create_texts(set, () => ES);
		assert.strictEqual(t.active({ count: 1 }), '1 activa');
		assert.strictEqual(t.active({ count: 2 }), '2 activas');
		assert.strictEqual(create_texts(set).active({ count: 1 }), '1 active');
	});
});

describe('format_count', () => {
	test('a count takes the tag’s digit grouping', () => {
		assert.strictEqual(format_count('en', 12345), '12,345');
		assert.strictEqual(format_count('es', 12345), '12.345');
	});

	test('no Intl data reads ungrouped', () => {
		assert.strictEqual(format_count(null, 12345), '12345');
	});

	test('other number values read as written', () => {
		const set = define_texts({ y: { en: 'In {year}' } });
		assert.strictEqual(format_text(set.y, EN, { year: 15880 }), 'In 15880');
	});
});

describe('interpolate', () => {
	test('a placeholder with no value is left as written', () => {
		assert.strictEqual(interpolate('a {b} c', {}), 'a {b} c');
		assert.strictEqual(interpolate('a {b} c', undefined), 'a {b} c');
	});

	test('a name every object inherits is left as written when it has no value', () => {
		assert.strictEqual(interpolate('{constructor} {toString}', {}), '{constructor} {toString}');
		assert.strictEqual(interpolate('{constructor}', { constructor: 'x' }), 'x');
	});

	test('a value from a class getter fills its placeholder', () => {
		class Person {
			#name = 'Ada';
			get name(): string {
				return this.#name;
			}
		}
		assert.strictEqual(interpolate('hi {name}', new Person() as never), 'hi Ada');
	});

	test('a number substitutes as its string', () => {
		assert.strictEqual(interpolate('{n}!', { n: 3 }), '3!');
	});
});

describe('define_texts', () => {
	test('registers the set', () => {
		assert.ok(is_text_set(texts));
		assert.ok(is_text_set(define_texts({ a: { en: 'A' } })));
		assert.notOk(is_text_set({ members: { en: 'Members' } }));
	});

	test('the mark is a registered symbol, invisible to entries and JSON', () => {
		assert.ok(Symbol.for('@fuzdev/fuz_util/texts.text_set') in texts);
		assert.deepEqual(Object.keys(define_texts({ a: { en: 'A' } })), ['a']);
		assert.strictEqual(JSON.stringify(define_texts({ a: { en: 'A' } })), '{"a":{"en":"A"}}');
	});
});

describe('create_texts', () => {
	test('reads the context at every call', () => {
		let context: TextContext = EN;
		const t = create_texts(texts, () => context);
		assert.strictEqual(t.members(), 'Members');
		assert.strictEqual(t.member_count({ count: 2 }), '2 members');
		context = ES;
		assert.strictEqual(t.members(), 'Integrantes');
		assert.strictEqual(t.joined({ date: 'hoy' }), 'Se unió el hoy');
		assert.strictEqual(t.files_left({ count: 2, place: 'Y' }), '2 files left in Y');
	});

	test('reads English with no context', () => {
		assert.strictEqual(create_texts(texts).members(), 'Members');
	});

	test('its params are typed from the English', () => {
		const t = create_texts(texts);
		// checked by the typecheck, never run
		const type_checks = (): void => {
			// @ts-expect-error a text with no placeholders takes no params
			t.members({});
			// @ts-expect-error `date` is required
			t.joined({});
			// @ts-expect-error a plural requires `count`
			t.member_count({});
			// @ts-expect-error `place` is required beside `count`
			t.files_left({ count: 1 });
			define_texts_es({
				// @ts-expect-error a locale the definer wasn't given
				a: { en: 'A', fr: 'A' }
			});
			define_texts_es({
				// @ts-expect-error a translation takes its English's shape
				b: { en: 'B', es: { other: 'B' } }
			});
			// a `{count}` may take forms in a language whatever its English is
			define_texts_es({
				c: { en: '{count} active', es: { one: '{count} activa', other: '{count} activas' } }
			});
			// @ts-expect-error a `{count}` is a number
			create_texts(define_texts({ d: { en: '{count} active' } })).d({ count: '3' });
		};
		assert.strictEqual(typeof type_checks, 'function');
	});

	test('a text is a function `split_text` can split, in each language', () => {
		let context: TextContext = EN;
		const t = create_texts(texts, () => context);
		assert.deepEqual(split_text(t.joined, ['date']), [{ text: 'Joined ' }, { slot: 'date' }]);
		context = ES;
		assert.deepEqual(split_text(t.joined, ['date']), [{ text: 'Se unió el ' }, { slot: 'date' }]);
	});
});
