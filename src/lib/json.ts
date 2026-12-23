export type Json = JsonPrimitive | JsonObject | JsonArray;

export type JsonPrimitive = string | number | boolean | null;

export interface JsonObject extends Record<string, Json> {}

export interface JsonArray extends Array<Json> {}

/** The kinds of JSON value: like `typeof`, with `'null'` and `'array'` apart from `'object'`. */
export type JsonType = 'string' | 'number' | 'boolean' | 'null' | 'object' | 'array';

/**
 * The `JsonType` of `value`, or `undefined` for `undefined`, a function, a bigint or a symbol.
 */
export const json_type_of = (value: Json): JsonType | undefined => {
	const type = typeof value;
	switch (type) {
		case 'string':
		case 'number':
		case 'boolean':
			return type;
		case 'object': {
			return value === null ? 'null' : Array.isArray(value) ? 'array' : 'object';
		}
		default: {
			// "undefined" | "function" | "bigint" | "symbol"
			return undefined;
		}
	}
};

/**
 * Writes `data` as JS source, the expression `JSON.parse('…')`. For large data V8 parses that faster
 * than an object literal.
 *
 * The source is broken when a string or key in `data` has a `"`, a `\`, or a control character such
 * as a newline: evaluating it throws or gives different data.
 *
 * @param stringify - must return JSON
 */
export const json_embed = <T>(data: T, stringify: (data: T) => string = JSON.stringify): string =>
	`JSON.parse('${stringify(data).replaceAll("'", "\\'").replaceAll('\n', '\\\n')}')`;

/**
 * Like `JSON.stringify` with object keys in a fixed order at every depth, so the order they were
 * added in doesn't change the text or a hash of it. Integer keys come first, ascending, and the rest
 * are sorted by UTF-16 code unit.
 *
 * Despite the type it returns `undefined` where `JSON.stringify` does, as for `undefined` or a
 * function.
 */
export const json_stringify_deterministic = (value: unknown): string =>
	JSON.stringify(value, (_key, val) => {
		if (val !== null && typeof val === 'object' && !Array.isArray(val) && !is_boxed(val)) {
			const sorted: Record<string, unknown> = Object.create(null); // so `__proto__` is a plain key
			const keys = Object.keys(val).sort();
			for (const k of keys) {
				sorted[k] = val[k];
			}
			return sorted;
		}
		return val;
	});

/** Whether `JSON.stringify` writes `value` as the primitive it wraps, and not as an object. */
const is_boxed = (value: object): boolean =>
	value instanceof Number ||
	value instanceof String ||
	value instanceof Boolean ||
	value instanceof BigInt;
