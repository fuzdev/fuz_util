/**
 * Texts: UI text declared as data, every language of one text side by side,
 * read as functions in whatever locale is current at each call.
 *
 * A library declares its English with `define_texts`:
 *
 * ```ts
 * export const CLASSROOM_TEXT_SET = define_texts({
 * 	members: {en: 'Members'},
 * 	joined: {en: 'Joined {date}'},
 * 	member_count: {en: {one: '{count} member', other: '{count} members'}},
 * });
 * export type ClassroomTexts = Texts<typeof CLASSROOM_TEXT_SET>;
 * ```
 *
 * and reads it through `create_texts`: `t.members()`,
 * `t.member_count({count})`. An app names its languages once:
 *
 * ```ts
 * export const {define_texts, extend_texts} = create_text_definers<'es' | 'fr'>();
 * ```
 *
 * The app's `define_texts` takes each translation beside its English. Its
 * `extend_texts` translates a library's set, whose English stays where the
 * library wrote it.
 *
 * The grammar is `{name}` substitution and nothing else, with ASCII letters,
 * digits, and `_` in a name. Plurals are objects keyed by plural category
 * rather than ICU syntax. A text with a `{count}` can have plural forms in any
 * language whatever its English is, so English can say `'{count} active'` and
 * Spanish `activa` / `activas`. English is required, and every other language
 * falls back to it.
 *
 * Write one whole sentence per text: a noun interpolated into a sentence
 * (`Delete {thing}`) can't take the agreement other languages need. A value
 * rendered as markup (a link, a bold name) is a placeholder all the same,
 * split around with `split_text`.
 *
 * @module
 */

/** A plural category, as `Intl.PluralRules` names them. */
export type PluralCategory = Intl.LDMLPluralRule;

/**
 * A plural text's forms in one language, keyed by plural category. `other` is
 * required: it stands in for any category left out, and it is the form for every
 * count in a locale with no plural rule (`TextContext.intl_tag`).
 */
export type PluralForms = { other: string } & Partial<
	Record<Exclude<PluralCategory, 'other'>, string>
>;

/** One language's wording of a text: a string, or a plural text's forms. */
export type TextValue = string | PluralForms;

/**
 * The shape a translation takes, given the English: forms for forms, and a
 * string for a string. Where the English string has a `{count}`, either will do.
 */
export type TranslationOf<T extends TextValue> = T extends string
	? 'count' extends PlaceholderNames<T>
		? string | PluralForms
		: string
	: PluralForms;

/** A text's languages beside English: a wording per locale, and which of those are drafts. */
export type TextTranslation<T extends TextValue = TextValue, L extends string = never> = Readonly<
	Partial<Record<L, TranslationOf<T>>>
> & {
	/** The languages whose wording here no person has reviewed yet. */
	readonly draft?: ReadonlyArray<L>;
};

/** One text: its English, and its other languages `L`. */
export type TextDef<T extends TextValue = TextValue, L extends string = never> = {
	readonly en: T;
} & TextTranslation<T, L>;

/** Any text, whatever its languages: what the formatter reads. */
export interface AnyTextDef {
	readonly en: TextValue;
	readonly draft?: ReadonlyArray<string>;
}

/**
 * The key a text set carries to be told apart from any other object — a
 * registered symbol, so a set made by another loaded copy of this module is
 * still recognized.
 */
const TEXT_SET_MARK: unique symbol = Symbol.for('@fuzdev/fuz_util/texts.text_set');

/**
 * A text set: what `define_texts` and `extend_texts` return — the
 * definitions, marked so a set is told apart from any other export. A spread
 * copy of a set loses the mark.
 */
export type TextSet<
	T extends Record<string, TextValue> = Record<string, TextValue>,
	L extends string = never
> = {
	readonly [K in keyof T]: TextDef<T[K], L>;
} & { readonly [TEXT_SET_MARK]: true };

/** Any text set, whatever its languages. */
export type AnyTextSet = Readonly<Record<string, AnyTextDef>> & {
	readonly [TEXT_SET_MARK]: true;
};

/** The keys of the texts of the set `S`. */
type TextSetKey<S> = Exclude<keyof S, typeof TEXT_SET_MARK>;

/** Marks `defs` itself as a text set. The mark isn't enumerable. */
const mark_text_set = <T extends object>(defs: T): T =>
	Object.defineProperty(defs, TEXT_SET_MARK, { value: true });

/** Whether `value` is a text set a definer returned. */
export const is_text_set = (value: unknown): value is AnyTextSet =>
	typeof value === 'object' && value !== null && TEXT_SET_MARK in value;

/** The English of each text of the set `S`, by key. */
export type TextSetEnglish<S> = {
	readonly [K in keyof S as K extends TextSetKey<S> ? K : never]: S[K] extends {
		readonly en: infer E extends TextValue;
	}
		? E
		: never;
};

/**
 * Translations for every text of the set `S` into the languages `L`. Each key of
 * `S` is required, with `null` for none yet, so a text added to `S` is a type
 * error until the app handles it. A language missing from an entry isn't an
 * error, and reads as English.
 */
export type TextTranslations<S, L extends string> = {
	readonly [K in keyof TextSetEnglish<S>]: TextTranslation<TextSetEnglish<S>[K], L> | null;
};

export interface TextDefiners<L extends string> {
	/**
	 * Declares a text set, each text's English beside its translations into
	 * `L`. The English of each text is kept literal, so a text's parameters are
	 * inferred from its `{name}` placeholders.
	 */
	define_texts: <const T extends Record<string, TextValue>>(defs: {
		[K in keyof T]: TextDef<T[K], L>;
	}) => TextSet<T, L>;
	/**
	 * A copy of a library's text set in the languages `L`: each text's English as
	 * the library wrote it, beside its wording from `translations`. Any
	 * translations `set` already has are dropped.
	 */
	extend_texts: <S extends AnyTextSet>(
		set: S,
		translations: TextTranslations<S, L>
	) => TextSet<TextSetEnglish<S>, L>;
}

/** The definers for an app's languages `L`. */
export const create_text_definers = <L extends string>(): TextDefiners<L> => ({
	define_texts: (defs) => mark_text_set(defs) as never,
	extend_texts: (set, translations) => {
		const defs: Record<string, AnyTextDef> = {};
		for (const [key, def] of Object.entries(set as Record<string, AnyTextDef>)) {
			const translation = (translations as Record<string, object | null | undefined>)[key];
			defs[key] = translation ? { ...translation, en: def.en } : { en: def.en };
		}
		return mark_text_set(defs) as never;
	}
});

/** Declares a text set in English, as a library does (`TextDefiners.define_texts`). */
export const { define_texts } = create_text_definers<never>();

// params

/** The names of the `{name}` placeholders in `S`. */
export type PlaceholderNames<S extends string> = S extends `${string}{${infer P}}${infer Rest}`
	? P | PlaceholderNames<Rest>
	: never;

/** The names of the placeholders across every form of `T`. */
export type TextPlaceholderNames<T extends TextValue> = T extends string
	? PlaceholderNames<T>
	: PlaceholderNames<Extract<T[keyof T], string>>;

/** A value substituted for a placeholder. */
export type TextParam = string | number;

/**
 * The parameters a text takes: one per placeholder, and `count` — a number,
 * since a translation may pick its form by it — for a plural or a `{count}`.
 */
export type TextParams<T extends TextValue> = T extends string
	? 'count' extends PlaceholderNames<T>
		? { count: number } & Record<Exclude<PlaceholderNames<T>, 'count'>, TextParam>
		: Record<PlaceholderNames<T>, TextParam>
	: { count: number } & Record<Exclude<TextPlaceholderNames<T>, 'count'>, TextParam>;

/**
 * A text as a function: of nothing for a string with no placeholders, of its
 * parameters otherwise.
 */
export type TextFn<T extends TextValue> = T extends string
	? [PlaceholderNames<T>] extends [never]
		? () => string
		: (params: TextParams<T>) => string
	: (params: TextParams<T>) => string;

/** The keys of the texts of the set `S`. */
export type TextKey<S> = Extract<keyof TextSetEnglish<S>, string>;

/**
 * The keys of the texts of the set `S` that take no values — what a table can
 * name to be read as `t[key]()`.
 */
export type PlainTextKey<S> = {
	[K in TextKey<S>]: TextSetEnglish<S>[K] extends string
		? [PlaceholderNames<TextSetEnglish<S>[K]>] extends [never]
			? K
			: never
		: never;
}[TextKey<S>];

/** A text set as functions, such as `t.members()` and `t.member_count({count})`. */
export type Texts<S> = {
	readonly [K in keyof TextSetEnglish<S>]: TextFn<TextSetEnglish<S>[K]>;
};

// formatting

/** The locale a text is formatted for. */
export interface TextContext {
	/**
	 * The language to read, `en` or another key of a `TextDef`. A text without it reads as
	 * English.
	 */
	readonly locale: string;
	/**
	 * The BCP 47 tag `Intl` reads for the plurals and `{count}` digits of `locale`'s own
	 * wordings. The English always uses `en`, whatever this is. Use `null` for a locale
	 * `Intl` has no data for: its counts are then all `other` and ungrouped, where `Intl`
	 * would format them as the runtime's default locale.
	 *
	 * A malformed tag, such as `pt_BR` for `pt-BR`, throws a `RangeError` when one of those
	 * wordings is read with a count.
	 */
	readonly intl_tag: string | null;
	/**
	 * Rewrites each chosen wording before its values go in, as a pseudo-locale does
	 * to show which text on screen nobody extracted. A `{name}` it alters gets no value.
	 */
	readonly transform?: (text: string) => string;
}

/** English, for a text read outside any app's locale. */
export const TEXT_CONTEXT_EN: TextContext = { locale: 'en', intl_tag: 'en' };

const plural_rules_cache: Map<string, Intl.PluralRules> = new Map();

/**
 * The plural category of `count` under the `Intl` tag `intl_tag`, or `other` when that is
 * `null`.
 */
export const select_plural = (intl_tag: string | null, count: number): PluralCategory => {
	if (intl_tag === null) return 'other';
	let rules = plural_rules_cache.get(intl_tag);
	if (!rules) {
		rules = new Intl.PluralRules(intl_tag);
		plural_rules_cache.set(intl_tag, rules);
	}
	return rules.select(count);
};

const number_formats: Map<string, Intl.NumberFormat> = new Map();

/**
 * A count in the digits of the `Intl` tag `intl_tag` (`1,000`, `10.000`), or
 * ungrouped when that is `null`.
 */
export const format_count = (intl_tag: string | null, count: number): string => {
	if (intl_tag === null) return String(count);
	let format = number_formats.get(intl_tag);
	if (!format) {
		format = new Intl.NumberFormat(intl_tag);
		number_formats.set(intl_tag, format);
	}
	return format.format(count);
};

const PLACEHOLDER_PATTERN = /\{(\w+)\}/g;

/**
 * Substitutes each `{name}` in `text` with its value. A placeholder with no
 * value is left as written, so the bug shows on screen rather than breaking
 * the page. A misspelled one in a translation ends up there, since the types
 * take a text's parameters from its English alone.
 */
export const interpolate = (
	text: string,
	params: Readonly<Record<string, TextParam>> | undefined
): string => interpolate_with_count(text, params, undefined);

/** `interpolate`, with `count` written as `formatted_count` when that is given. */
const interpolate_with_count = (
	text: string,
	params: Readonly<Record<string, TextParam>> | undefined,
	formatted_count: string | undefined
): string =>
	params === undefined
		? text
		: text.replace(PLACEHOLDER_PATTERN, (match, name: string) => {
				if (name === 'count' && formatted_count !== undefined) return formatted_count;
				const value =
					name in Object.prototype && !Object.hasOwn(params, name) ? undefined : params[name];
				return value === undefined ? match : String(value);
			});

/**
 * A text's wording for `context`: the locale's own when it has one, English
 * otherwise, with a plural form chosen by the rule of whichever language the
 * wording is in. A plural given no numeric `count` takes `other`.
 *
 * A numeric `count` is written in that language's digits. Other number values
 * (a year, a position) are written as they are.
 */
export const format_text = (
	def: AnyTextDef,
	context: TextContext,
	params?: Readonly<Record<string, TextParam>>
): string => {
	const { locale } = context;
	// `draft` is the one key of a text that isn't a language
	const own =
		locale !== 'en' && locale !== 'draft' && Object.hasOwn(def, locale)
			? (def as unknown as Record<string, unknown>)[locale]
			: undefined;
	const translated = own !== undefined && own !== null;
	const text = translated ? (own as TextValue) : def.en;
	const intl_tag = translated ? context.intl_tag : TEXT_CONTEXT_EN.intl_tag;
	const count = params?.count;
	let chosen: string;
	if (typeof text === 'string') {
		chosen = text;
	} else {
		const category = typeof count === 'number' ? select_plural(intl_tag, count) : 'other';
		chosen = text[category] ?? text.other;
	}
	return interpolate_with_count(
		context.transform ? context.transform(chosen) : chosen,
		params,
		typeof count === 'number' ? format_count(intl_tag, count) : undefined
	);
};

/**
 * A text set read in whatever locale `get_context` returns at each call, so a
 * text called inside a reactive scope follows a locale held in state.
 *
 * @param get_context - English when omitted
 */
export const create_texts = <S extends AnyTextSet>(
	set: S,
	get_context: () => TextContext = () => TEXT_CONTEXT_EN
): Texts<S> => {
	const texts: Record<string, (params?: Readonly<Record<string, TextParam>>) => string> = {};
	for (const [key, def] of Object.entries(set as Record<string, AnyTextDef>)) {
		texts[key] = (params) => format_text(def, get_context(), params);
	}
	return texts as Texts<S>;
};

// markup slots

/** One piece of a text split around its slots: its own words, or a slot by name. */
export type TextPiece<T extends string = string> =
	{ text: string; slot?: undefined } | { text?: undefined; slot: T };

const TEXT_SLOT_MARK = '\u0000';

/**
 * Splits a text around the values a component renders as markup, such as a link,
 * in the order the text's language puts them. A slot the text leaves out is
 * missing from the pieces, and one it repeats comes back each time.
 *
 * Pass any other value in a wrapper: `(p) => t.invited({...p, count})`.
 *
 * @param slots - the names of the text's values to render as markup
 */
export const split_text = <T extends string>(
	text: (params: Record<T, string>) => string,
	slots: ReadonlyArray<T>
): Array<TextPiece<T>> => {
	const params = {} as Record<T, string>;
	for (const slot of slots) params[slot] = TEXT_SLOT_MARK + slot + TEXT_SLOT_MARK;
	const parts = text(params).split(TEXT_SLOT_MARK);
	const pieces: Array<TextPiece<T>> = [];
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i]!;
		// the marks pair up, so the odd parts are the slot names between them
		if (i % 2 === 1) {
			if ((slots as ReadonlyArray<string>).includes(part)) pieces.push({ slot: part as T });
		} else if (part) {
			pieces.push({ text: part });
		}
	}
	return pieces;
};
