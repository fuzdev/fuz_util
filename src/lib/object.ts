import type { OmitStrict } from './types.ts';

/**
 * Whether `value` is a plain object, one made by a literal or `Object.create(null)`. It checks only
 * that `constructor` is `Object` or `undefined`. So it's wrong in some cases: `true` for `Math`, and
 * `false` for an object with a `constructor` property of its own or from another realm.
 */
export const is_plain_object = (value: any): boolean =>
	value ? value.constructor === Object || value.constructor === undefined : false;

/**
 * Creates an object with the same keys and the values `mapper` returns. `mapper` is given number keys
 * as strings, and symbol keys are left out.
 */
export const map_record = <T, K extends string | number, U>(
	obj: Record<K, T>,
	mapper: (value: T, key: string) => U
): Record<K, U> => {
	const result = {} as Record<K, U>;
	for (const key in obj) {
		result[key] = mapper(obj[key], key);
	}
	return result;
};

/** Creates a copy of `obj` without `keys`. */
export const omit = <T extends Record<K, any>, K extends keyof T>(
	obj: T,
	keys: Array<K>
): OmitStrict<T, K> => {
	const result = {} as T;
	// `for...in` gives number keys as strings
	const omitted: Array<unknown> = keys.map((k) => (typeof k === 'number' ? String(k) : k));
	for (const key in obj) {
		if (!omitted.includes(key)) {
			result[key] = obj[key];
		}
	}
	return result;
};

/**
 * Creates an object with the properties of `obj` that pass `should_pick`, whose `key` is always a
 * string, even where `K` is a number.
 */
export const pick_by = <T extends Record<K, any>, K extends string | number>(
	obj: T,
	should_pick: (value: any, key: K) => boolean
): Partial<T> => {
	const result = {} as Partial<T>;
	for (const key in obj) {
		const value = obj[key];
		if (should_pick(value, key as any)) {
			result[key] = value;
		}
	}
	return result;
};

/**
 * Creates a copy of `obj` without the properties whose value is `undefined`.
 *
 * @see https://github.com/Microsoft/TypeScript/issues/13195
 */
export const omit_undefined = <T extends Record<string | number, any>>(obj: T): T =>
	pick_by(obj, (v) => v !== undefined) as T;

/**
 * Creates a copy of `obj` with `keys` first, in the order given. A key that `obj` doesn't have is
 * added as `undefined`. Integer keys still come before all others, as in any JS object.
 */
export const reorder = <T extends Record<K, any>, K extends string | number>(
	obj: T,
	keys: Array<K>
): T => {
	const result = {} as T;
	for (const k of keys) result[k] = obj[k];
	// overwriting is probably faster than using
	// a `Set` to track what's already been added
	for (const k in obj) result[k] = obj[k];
	return result;
};

/**
 * Frozen empty object with no properties, good for options default values.
 */
export const EMPTY_OBJECT: Record<string | number | symbol, undefined> & object = Object.freeze({});

/**
 * Calls `cb` for each enumerable property of `obj` and of the objects and arrays inside it, depth
 * first, a parent before its children. An object that contains itself overflows the stack.
 *
 * @param cb - its third argument is the object that holds the property
 */
export const traverse = (obj: any, cb: (key: string, value: any, obj: any) => void): void => {
	if (!obj || typeof obj !== 'object') return;
	for (const k in obj) {
		const v = obj[k];
		cb(k, v, obj);
		traverse(v, cb);
	}
};

/**
 * Returns `obj`, or `undefined` if it's a plain object (`is_plain_object`) with no enumerable own
 * string keys. Any other value is returned as it is, `[]` included.
 */
export const transform_empty_object_to_undefined = <T>(obj: T): T | undefined => {
	if (is_plain_object(obj) && Object.keys(obj as object).length === 0) {
		return;
	}
	return obj;
};
