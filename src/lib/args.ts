import {
	parse,
	type AnySchema,
	type Schema,
	type SchemaIssue,
	type SchemaResult
} from '@fuzdev/fuz_schema/schema.ts';
import {
	get_schema_entries,
	resolve_schema_meta,
	unwrap_schema
} from '@fuzdev/fuz_schema/introspect.ts';

declare module '@fuzdev/fuz_schema/meta.ts' {
	interface SchemaMeta {
		/**
		 * Other names a CLI arg can be given by, on an entry of an args schema:
		 * `meta(s.with_default(s.boolean, false), {aliases: ['v']})`.
		 * Read by `args_parse`, `args_serialize`, `args_validate_schema`, and `args_extract_aliases`.
		 */
		aliases?: Array<string>;
	}
}

/** Parsed CLI arguments: positionals in `_`, and each flag under its name without `-` or `--`. */
export interface Args {
	_?: Array<string>;
	[key: string]: ArgValue;
}

export interface ParsedArgs extends Args {
	_: Array<string>;
}

export type ArgValue = string | number | boolean | undefined | Array<string | number | boolean>;

/** What a help listing shows of one arg. Nothing in this module reads it. */
export interface ArgSchema {
	type: string;
	default: ArgValue;
	description: string;
}

export interface ArgsAliasesResult {
	/** Each alias, mapped to the key of the entry it stands for. */
	aliases: Map<string, string>;
	/** The keys of the schema's entries, with or without aliases. */
	canonical_keys: Set<string>;
}

interface SchemaCacheEntry {
	/** Each alias, mapped to the key of the entry it stands for. */
	aliases: Map<string, string>;
	canonical_keys: Set<string>;
	/** The keys whose entry is a boolean under its wrappers, the only ones the `no-` sync touches. */
	boolean_keys: Set<string>;
	/** `null` when no aliases conflict. */
	conflict_issues: Array<SchemaIssue> | null;
}

const schema_cache: WeakMap<AnySchema, SchemaCacheEntry> = new WeakMap();

interface SchemaAnalysisResult {
	aliases: Map<string, string>;
	canonical_keys: Set<string>;
	boolean_keys: Set<string>;
	errors: Array<{
		type: 'alias_canonical_conflict' | 'duplicate_alias';
		alias: string;
		canonical: string;
		conflict_with: string;
	}>;
}

/** Reads a schema's entries. One that isn't an object under its wrappers gives empty results. */
const analyze_schema = (schema: AnySchema): SchemaAnalysisResult => {
	const aliases: Map<string, string> = new Map();
	const canonical_keys: Set<string> = new Set();
	const boolean_keys: Set<string> = new Set();
	const errors: SchemaAnalysisResult['errors'] = [];

	// the object's entries under any wrappers (optional, with_default, pipe, etc.)
	const entries = get_schema_entries(schema);
	if (!entries) return { aliases, canonical_keys, boolean_keys, errors };

	// First pass: collect all canonical keys
	for (const key of Object.keys(entries)) {
		canonical_keys.add(key);
	}

	// Second pass: process fields for aliases and booleans
	for (const [key, field_schema] of Object.entries(entries)) {
		// Track boolean fields for no- prefix sync
		if (unwrap_schema(field_schema).kind === 'boolean') {
			boolean_keys.add(key);
		}

		// found on any wrapper layer of the entry, the outermost that has it
		const field_aliases = resolve_schema_meta(field_schema, 'aliases');
		if (field_aliases) {
			for (const alias of field_aliases) {
				// Check for alias-canonical conflict
				if (canonical_keys.has(alias)) {
					errors.push({
						type: 'alias_canonical_conflict',
						alias,
						canonical: key,
						conflict_with: alias
					});
				}
				// Check for duplicate alias
				else if (aliases.has(alias)) {
					errors.push({
						type: 'duplicate_alias',
						alias,
						canonical: key,
						conflict_with: aliases.get(alias)!
					});
				} else {
					aliases.set(alias, key);
				}
			}
		}
	}
	return { aliases, canonical_keys, boolean_keys, errors };
};

/** The conflicts as schema issues, the shape `parse` reports. */
const to_conflict_issues = (errors: SchemaAnalysisResult['errors']): Array<SchemaIssue> =>
	errors.map((err) => ({
		kind: err.type,
		expected: 'a unique alias',
		received: 'string',
		path: [err.alias],
		message:
			err.type === 'alias_canonical_conflict'
				? `Alias '${err.alias}' for '${err.canonical}' conflicts with canonical key '${
						err.conflict_with
					}'`
				: `Alias '${err.alias}' is used by both '${err.canonical}' and '${err.conflict_with}'`
	}));

const get_schema_cache = (schema: AnySchema): SchemaCacheEntry => {
	let entry = schema_cache.get(schema);
	if (!entry) {
		const analysis = analyze_schema(schema);
		entry = {
			aliases: analysis.aliases,
			canonical_keys: analysis.canonical_keys,
			boolean_keys: analysis.boolean_keys,
			conflict_issues: analysis.errors.length > 0 ? to_conflict_issues(analysis.errors) : null
		};
		schema_cache.set(schema, entry);
	}
	return entry;
};

/**
 * Checks the aliases of an args schema: each must be unique, and none may be the key of an entry.
 * Nothing else is checked, so a schema that isn't an object passes.
 *
 * @returns `ok`, or the conflicts as `issues`, the same array on every call. Each has the `kind`
 * `'alias_canonical_conflict'` or `'duplicate_alias'`, a `path` that holds the alias, and a
 * `message` that says what it conflicts with.
 */
export const args_validate_schema = (
	schema: AnySchema
): { ok: true } | { ok: false; issues: Array<SchemaIssue> } => {
	const cache = get_schema_cache(schema);
	if (cache.conflict_issues) {
		return { ok: false, issues: cache.conflict_issues };
	}
	return { ok: true };
};

/**
 * Validates parsed CLI args against an object schema, with each alias replaced by the key of its
 * entry. A schema with conflicting aliases fails every parse, with the issues of
 * `args_validate_schema`.
 *
 * An `object` schema must have an entry for `_`, since `argv_parse` always sets it. Give an
 * array entry its default with `with_default_fn`, as in the example: every parse that falls
 * back to a `with_default` gets the same array.
 *
 * An alias gives way when its entry's own key is given too. Of two aliases for one entry, the
 * earlier key in `unparsed_args` wins. In both, an `undefined` value counts as not given.
 *
 * When the schema has both `x` and `no-x` as booleans with defaults, they are kept opposite. If
 * one is given, it decides. If both are, as by `-C --color` with `C` an alias of `no-color`, the
 * later key in `unparsed_args` does, and `argv_parse` puts the flag given last there. If neither
 * is given, `x` keeps its default and `no-x` becomes the opposite.
 *
 * @example
 * ```ts
 * const schema = s.object({
 *   _: s.with_default_fn(s.array(s.string), () => []),
 *   verbose: meta(s.with_default(s.boolean, false), {aliases: ['v']})
 * });
 * args_parse(argv_parse(['build', '-v']), schema);
 * // => {ok: true, value: {_: ['build'], verbose: true}}
 * ```
 */
export const args_parse = <TOutput extends Record<string, ArgValue> = Args>(
	unparsed_args: Args,
	schema: Schema<TOutput, any>
): SchemaResult<TOutput> => {
	const cache = get_schema_cache(schema);

	// Return conflict issues if schema has them
	if (cache.conflict_issues) {
		return { ok: false, issues: cache.conflict_issues };
	}

	// Build expanded args - copy canonical, expand aliases, strip alias keys,
	// copying arrays so the output never shares one with the caller's args.
	// A null prototype makes every key an own key, `__proto__` included,
	// and keeps `Object.prototype` members from reading as given args.
	const expanded: Record<string, ArgValue> = Object.create(null);
	// each given key's position in `unparsed_args`, for the `no-` sync to find the later one
	const positions: Map<string, number> = new Map();
	let position = 0;
	for (const [key, value] of Object.entries(unparsed_args)) {
		const canonical = cache.aliases.get(key);
		if (canonical === undefined) {
			// an `undefined` isn't given, so it doesn't replace the value of an earlier alias
			if (value !== undefined || expanded[key] === undefined) {
				expanded[key] = Array.isArray(value) ? [...value] : value;
			}
			if (value !== undefined) positions.set(key, position);
		} else if (
			expanded[canonical] === undefined &&
			(!Object.hasOwn(unparsed_args, canonical) || unparsed_args[canonical] === undefined)
		) {
			// only expand if canonical not already given (canonical takes precedence),
			// the alias key itself is stripped
			expanded[canonical] = Array.isArray(value) ? [...value] : value;
			if (value !== undefined) positions.set(canonical, position);
		}
		position++;
	}

	const parsed = parse(schema, expanded);

	if (parsed.ok) {
		// the output is `expanded` itself or what the schema made of it, never the caller's object
		const data = parsed.value as Record<string, ArgValue>;
		// sync each boolean `no-x` with its boolean `x`: the one given last wins, and when
		// only one is given it wins; when neither is, `no-x` follows `x` if `x` has a value
		for (const key in data) {
			if (!key.startsWith('no-')) continue;
			const base_key = key.substring(3);
			if (!cache.boolean_keys.has(key) || !cache.boolean_keys.has(base_key)) continue;
			const key_position = positions.get(key);
			const base_position = positions.get(base_key);
			if (
				key_position === undefined ||
				(base_position !== undefined && base_position > key_position)
			) {
				if (data[base_key] !== undefined) data[key] = !data[base_key];
			} else if (data[key] !== undefined) {
				data[base_key] = !data[key];
			}
		}
		// last, so a synced `__proto__` entry lands as an own key; a copy or a
		// transform's output keeps its own prototype
		if (data === expanded) Object.setPrototypeOf(data, Object.prototype);
	}

	return parsed;
};

/**
 * Turns args back into an argv array, such as for passing on to a subprocess.
 *
 * - The positionals come first, so that a bare flag doesn't take one as its value. From the first
 *   that starts with `-`, they go last instead, after a `--`.
 * - `true` becomes a bare flag, and an array repeats its flag for each item.
 * - A value is its own item after the flag, or joined to it with `=` when it starts with `-` or
 *   the flag with `--no-`: `-n=-5`, `--no-cache=why`.
 * - `false` and `undefined` are left out. A `false` is lost when the reader defaults the flag to
 *   `true`, since it isn't written as `--no-x`.
 * - Of an `x` and a `no-x` that are both truthy, only the later key is written, as `args_parse`
 *   resolves two booleans.
 *
 * @param schema - an args schema. With one, each flag is written under the shortest of its key
 * and its aliases.
 */
export const args_serialize = (args: Args, schema?: AnySchema): Array<string> => {
	const result: Array<string> = [];

	// Build reverse map (canonical → shortest alias) if schema provided
	let shortest_names: Map<string, string> | undefined;
	if (schema) {
		const cache = get_schema_cache(schema);
		shortest_names = new Map();
		// Group aliases by canonical key
		const aliases_by_canonical: Map<string, Array<string>> = new Map();
		for (const [alias, canonical] of cache.aliases) {
			if (!aliases_by_canonical.has(canonical)) {
				aliases_by_canonical.set(canonical, []);
			}
			aliases_by_canonical.get(canonical)!.push(alias);
		}
		// Find shortest for each canonical
		for (const [canonical, aliases] of aliases_by_canonical) {
			const all_names = [canonical, ...aliases];
			const shortest = all_names.reduce((a, b) => (a.length <= b.length ? a : b));
			shortest_names.set(canonical, shortest);
		}
	}

	const add_value = (name: string, value: string | number | boolean | undefined): void => {
		if (value === undefined) return;
		if (value === false) return; // Can't represent false as bare flag
		if (value === true) {
			result.push(name);
			return;
		}
		const text = value + '';
		// `argv_parse` reads a separate `-5` as a flag, and `--no-x` without `=` as a negation
		if (text.startsWith('-') || name.startsWith('--no-')) {
			result.push(`${name}=${text}`);
		} else {
			result.push(name, text);
		}
	};

	const keys = Object.keys(args);
	// whether `key` and `other` are both truthy and `other` comes later, so `key` is skipped
	// (an index of -1 is never later, so an inherited `other` never counts)
	const loses_to = (key: string, other: string): boolean =>
		keys.indexOf(other) > keys.indexOf(key) && !!args[key] && !!args[other];

	let positionals: Array<string> | null = null;
	for (const [key, value] of Object.entries(args)) {
		if (key === '_') {
			positionals = value ? (value as Array<string | number | boolean>).map((v) => v + '') : [];
		} else {
			// a `no-x` and `x` given both ways keep the later one, as `args_parse` resolves two booleans
			if (key.startsWith('no-') ? loses_to(key, key.substring(3)) : loses_to(key, 'no-' + key)) {
				continue;
			}

			// Determine the name to use (prefer shortest if schema provided)
			const use_key = shortest_names?.get(key) ?? key;
			const name = `${use_key.length === 1 ? '-' : '--'}${use_key}`;

			if (Array.isArray(value)) {
				for (const v of value) add_value(name, v);
			} else {
				add_value(name, value);
			}
		}
	}

	if (!positionals) return result;
	const dash_index = positionals.findIndex((p) => p.startsWith('-'));
	if (dash_index === -1) return [...positionals, ...result];
	return [...positionals.slice(0, dash_index), ...result, '--', ...positionals.slice(dash_index)];
};

/**
 * The aliases and keys of an args schema, both empty when it isn't an object schema. Of
 * conflicting aliases, one that is an entry's key is left out, and a duplicate stays with the
 * first entry that has it. `args_validate_schema` reports both.
 */
export const args_extract_aliases = (schema: AnySchema): ArgsAliasesResult => {
	const cache = get_schema_cache(schema);
	return {
		aliases: new Map(cache.aliases),
		canonical_keys: new Set(cache.canonical_keys)
	};
};

/** `value` as a number when `Number` reads it as a finite one. A blank string stays a string. */
const coerce_value = (value: string): string | number => {
	// Handle empty string
	if (value === '') return value;
	// Try to parse as number
	const num = Number(value);
	// Return number if valid and finite, otherwise keep as string
	// "123" -> 123, "12.5" -> 12.5, "1e5" -> 100000
	// But "123abc" -> "123abc", "NaN" -> "NaN", "Infinity" -> "Infinity"
	if (!Number.isNaN(num) && Number.isFinite(num) && value.trim() !== '') {
		return num;
	}
	return value;
};

/**
 * Sets a key and makes it the last one. `args_parse` reads the order of the keys to tell which of
 * `x` and `no-x` was given last.
 */
const set_last = (args: Args, key: string, value: ArgValue): void => {
	// deleting first moves an existing key to the end
	// eslint-disable-next-line @typescript-eslint/no-dynamic-delete
	delete args[key];
	args[key] = value;
};

/** Sets the value of a flag, or adds it to those the flag already has, as an array. */
const set_arg = (args: Args, key: string, value: string | number | boolean): void => {
	if (key in args) {
		// Convert to array or push to existing array
		const existing = args[key];
		if (Array.isArray(existing)) {
			existing.push(value);
			set_last(args, key, existing);
		} else {
			set_last(args, key, [existing!, value]);
		}
	} else {
		args[key] = value;
	}
};

/**
 * Parses an argv array into flags and positionals, for `args_parse` to validate.
 *
 * - `--flag` and `-f` → `true`, and `--no-flag` → `{flag: false}`
 * - `--flag value`, `--flag=value`, `-f value`, and `-f=value` → the value, and `--flag=` → `''`
 * - `-abc value` → `{a: true, b: true, c: 'value'}`
 * - `--a 1 --a 2` → `{a: [1, 2]}`, while a bare `--a` or a `--no-a` replaces what came before it
 * - `--` → everything after it is a positional
 * - `-` alone → dropped, unless it comes after `--`
 *
 * It doesn't know which flags are boolean, so in `--verbose build` it reads `build` as the value
 * of `verbose`. Put positionals before the flags or after `--`. A value that starts with `-`
 * needs the `=` form: `--count=-5`.
 *
 * A flag's value that reads as a number becomes one, so `007` is `7` and `0x10` is `16`, and a
 * string entry of an `args_parse` schema refuses it. A flag given once isn't an array, so an array
 * entry refuses it. Positionals stay strings.
 *
 * The flags are in the order each was last given, except that integer-like ones come first, as
 * in any JS object. The object has no prototype, so any flag name is safe as a key, `__proto__`
 * included.
 *
 * @param argv - without the runtime and the script, as `process.argv.slice(2)`
 */
export const argv_parse = (argv: Array<string>): ParsedArgs => {
	// Use Object.create(null) to allow __proto__ as a normal key
	// This prevents prototype pollution and makes all key names work
	const args = Object.create(null) as ParsedArgs;
	args._ = [];
	const positionals = args._;

	let i = 0;
	let flags_done = false; // Set to true after seeing --

	while (i < argv.length) {
		const arg = argv[i]!;

		// After --, everything is a positional
		if (flags_done) {
			positionals.push(arg);
			i++;
			continue;
		}

		// -- stops flag parsing
		if (arg === '--') {
			flags_done = true;
			i++;
			continue;
		}

		// Long flag: --flag or --flag=value or --no-flag
		if (arg.startsWith('--')) {
			const rest = arg.slice(2);

			// Handle --flag=value
			const equals_index = rest.indexOf('=');
			if (equals_index !== -1) {
				const key = rest.slice(0, equals_index);
				const value = rest.slice(equals_index + 1);
				// Empty value after = becomes empty string (explicit value assignment)
				set_arg(args, key, coerce_value(value));
				i++;
				continue;
			}

			// Handle --no-flag (negation) - includes --no- which sets '' to false
			if (rest.startsWith('no-')) {
				const key = rest.slice(3); // May be empty string for --no-
				set_last(args, key, false);
				i++;
				continue;
			}

			// Handle --flag or --flag value
			const key = rest;
			const next = argv[i + 1];

			// If next arg exists and doesn't look like a flag, it's the value
			if (next !== undefined && !next.startsWith('-')) {
				set_arg(args, key, coerce_value(next));
				i += 2;
			} else {
				// Boolean flag
				set_last(args, key, true);
				i++;
			}
			continue;
		}

		// Single dash is ignored
		if (arg === '-') {
			i++;
			continue;
		}

		// Short flag(s): -f or -abc or -f value
		if (arg.startsWith('-') && arg.length > 1) {
			const chars = arg.slice(1);

			// Handle -f=value (short flag with equals)
			const equals_index = chars.indexOf('=');
			if (equals_index !== -1) {
				const key = chars.slice(0, equals_index);
				const value = chars.slice(equals_index + 1);
				// For -abc=value, set a and b to true, c gets value
				for (let j = 0; j < key.length - 1; j++) {
					set_last(args, key[j]!, true);
				}
				if (key.length > 0) {
					set_arg(args, key[key.length - 1]!, coerce_value(value));
				}
				i++;
				continue;
			}

			// Handle combined flags: -abc means -a -b -c
			// Last flag can take a value if next arg isn't a flag
			const next = argv[i + 1];
			const has_value = next !== undefined && !next.startsWith('-');

			for (let j = 0; j < chars.length; j++) {
				const char = chars[j]!;
				const is_last = j === chars.length - 1;

				if (is_last && has_value) {
					// Last char gets the value
					set_arg(args, char, coerce_value(next));
					i += 2;
				} else {
					// Boolean flag
					set_last(args, char, true);
					if (is_last) i++;
				}
			}
			continue;
		}

		// Positional argument
		positionals.push(arg);
		i++;
	}

	return args;
};
