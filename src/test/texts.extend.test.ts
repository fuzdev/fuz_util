import { describe, assert, test } from 'vitest';

import {
	create_texts,
	create_text_definers,
	define_texts,
	is_text_set,
	type PlainTextKey,
	type TextContext,
	type TextKey
} from '#lib/texts.ts';

const LIBRARY_TEXT_SET = define_texts({
	close: { en: 'close' },
	greeting: { en: 'Hello, {name}' },
	item_count: { en: { one: '{count} item', other: '{count} items' } }
});

const ES: TextContext = { locale: 'es', intl_tag: 'es' };

const { extend_texts } = create_text_definers<'es' | 'fr'>();
const { extend_texts: extend_texts_es } = create_text_definers<'es'>();

describe('extend_texts', () => {
	const extended = extend_texts(LIBRARY_TEXT_SET, {
		close: { es: 'cerrar', draft: ['es'] },
		greeting: { es: 'Hola, {name}', fr: 'Bonjour, {name}' },
		item_count: null
	});

	test('adds the translations beside the English', () => {
		assert.ok(is_text_set(extended));
		const t = create_texts(extended, () => ES);
		assert.strictEqual(t.close(), 'cerrar');
		assert.strictEqual(t.greeting({ name: 'Ana' }), 'Hola, Ana');
		assert.deepEqual(extended.close.draft, ['es']);
	});

	test('`null` reads as the English', () => {
		const t = create_texts(extended, () => ES);
		assert.strictEqual(t.item_count({ count: 2 }), '2 items');
	});

	test("keeps the library's English and leaves the library's set alone", () => {
		assert.strictEqual(extended.close.en, 'close');
		assert.strictEqual(create_texts(extended).close(), 'close');
		assert.deepEqual(LIBRARY_TEXT_SET.close, { en: 'close' });
	});

	test('the extended texts have the library texts’ shape', () => {
		const library = create_texts(LIBRARY_TEXT_SET);
		const own: typeof library = create_texts(extended, () => ES);
		assert.strictEqual(library.close(), 'close');
		assert.strictEqual(own.close(), 'cerrar');
	});

	test('every key is required, and only the set’s keys', () => {
		// checked by the typecheck, never run
		const type_checks = (): void => {
			// @ts-expect-error `item_count` is missing
			extend_texts_es(LIBRARY_TEXT_SET, {
				close: null,
				greeting: null
			});
			extend_texts_es(LIBRARY_TEXT_SET, {
				close: null,
				greeting: null,
				item_count: null,
				// @ts-expect-error a key the set doesn't have
				gone: null
			});
			extend_texts_es(LIBRARY_TEXT_SET, {
				// @ts-expect-error a locale the definers weren't given
				close: { fr: 'fermer' },
				greeting: null,
				item_count: null
			});
			extend_texts_es(LIBRARY_TEXT_SET, {
				// @ts-expect-error a plural's translation is forms
				item_count: { es: 'artículos' },
				close: null,
				greeting: null
			});
		};
		assert.strictEqual(typeof type_checks, 'function');
	});
});

describe('TextKey and PlainTextKey', () => {
	test('name the set’s keys, and those of texts with no values', () => {
		const t = create_texts(LIBRARY_TEXT_SET);
		const plain: PlainTextKey<typeof LIBRARY_TEXT_SET> = 'close';
		assert.strictEqual(t[plain](), 'close');
		const any_key: TextKey<typeof LIBRARY_TEXT_SET> = 'item_count';
		assert.strictEqual(any_key, 'item_count');
		// checked by the typecheck, never run
		const type_checks = (): void => {
			// @ts-expect-error `greeting` takes a value
			const _a: PlainTextKey<typeof LIBRARY_TEXT_SET> = 'greeting';
			// @ts-expect-error not a key of the set
			const _b: TextKey<typeof LIBRARY_TEXT_SET> = 'gone';
		};
		assert.strictEqual(typeof type_checks, 'function');
	});
});
