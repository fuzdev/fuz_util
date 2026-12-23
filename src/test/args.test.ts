import { describe, test, assert } from 'vitest';
import * as s from '@fuzdev/fuz_schema/schema.ts';
import { meta } from '@fuzdev/fuz_schema/meta.ts';

import {
	args_validate_schema,
	args_parse,
	args_serialize,
	args_extract_aliases,
	argv_parse,
	type Args
} from '#lib/args.ts';

describe('args_validate_schema', () => {
	test('valid schema with no aliases', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, false)
		});
		const result = args_validate_schema(schema);
		assert.strictEqual(result.ok, true);
		assert.strictEqual('issues' in result, false);
	});

	test('valid schema with aliases', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }),
			output: meta(s.with_default(s.string, ''), { aliases: ['o', 'out'] })
		});
		const result = args_validate_schema(schema);
		assert.strictEqual(result.ok, true);
	});

	test('detects alias-canonical conflict', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o'] }),
			o: s.with_default(s.boolean, false)
		});
		const result = args_validate_schema(schema);
		assert.strictEqual(result.ok, false);
		if (!result.ok) {
			assert.isDefined(result.issues);
			assert.include(result.issues[0]?.message, 'conflicts with canonical key');
		}
	});

	test('detects duplicate alias', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }),
			version: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const result = args_validate_schema(schema);
		assert.strictEqual(result.ok, false);
		if (!result.ok) {
			assert.isDefined(result.issues);
			assert.include(result.issues[0]?.message, 'is used by both');
		}
	});

	test('caches schema analysis (multiple calls use same cached data)', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, false)
		});
		const result1 = args_validate_schema(schema);
		const result2 = args_validate_schema(schema);
		// Both calls should succeed and use cached analysis
		assert.strictEqual(result1.ok, true);
		assert.strictEqual(result2.ok, true);
		// The cached issues should be the same array when there are conflicts
		const bad_schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o'] }),
			o: s.with_default(s.boolean, false)
		});
		const bad1 = args_validate_schema(bad_schema);
		const bad2 = args_validate_schema(bad_schema);
		assert.strictEqual(bad1.ok, false);
		assert.strictEqual(bad2.ok, false);
		if (!bad1.ok && !bad2.ok) {
			assert.strictEqual(bad1.issues, bad2.issues); // Same cached issues array
		}
	});

	test('handles non-object schema gracefully', () => {
		const schema = s.string;
		const result = args_validate_schema(schema);
		assert.strictEqual(result.ok, true); // No conflicts possible
	});

	test('conflicts are schema issues', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o', 'v'] }),
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }),
			o: s.with_default(s.boolean, false)
		});
		const result = args_validate_schema(schema);
		assert.strictEqual(result.ok, false);
		if (result.ok) return;
		assert.strictEqual(result.issues.length, 2);
		const [conflict, duplicate] = result.issues;
		assert.deepEqual(conflict, {
			kind: 'alias_canonical_conflict',
			expected: 'a unique alias',
			received: 'string',
			path: ['o'],
			message: "Alias 'o' for 'output' conflicts with canonical key 'o'"
		});
		assert.deepEqual(duplicate, {
			kind: 'duplicate_alias',
			expected: 'a unique alias',
			received: 'string',
			path: ['v'],
			message: "Alias 'v' is used by both 'verbose' and 'output'"
		});
		// the key order every `SchemaIssue` has
		for (const issue of result.issues) {
			assert.deepEqual(Object.keys(issue), ['kind', 'expected', 'received', 'path', 'message']);
			assert.strictEqual(s.format_issue(issue), `${issue.path[0] as string}: ${issue.message}`);
		}
	});
});

describe('args_serialize', () => {
	test('empty object', () => {
		assert.deepEqual(args_serialize({}), []);
	});

	test('positionals first', () => {
		assert.deepEqual(args_serialize({ _: ['a', 'b'], watch: true }), ['a', 'b', '--watch']);
	});

	test('single char uses single dash', () => {
		assert.deepEqual(args_serialize({ v: true, w: 'foo' }), ['-v', '-w', 'foo']);
	});

	test('boolean true becomes bare flag', () => {
		assert.deepEqual(args_serialize({ watch: true }), ['--watch']);
	});

	test('boolean false is skipped', () => {
		assert.deepEqual(args_serialize({ watch: false }), []);
	});

	test('undefined is skipped', () => {
		assert.deepEqual(args_serialize({ watch: undefined, verbose: true }), ['--verbose']);
	});

	test('arrays repeat the flag', () => {
		assert.deepEqual(args_serialize({ file: ['a', 'b'] }), ['--file', 'a', '--file', 'b']);
	});

	test('no- prefix skipped when base is truthy', () => {
		assert.deepEqual(args_serialize({ watch: true, 'no-watch': false }), ['--watch']);
	});

	test('no- prefix serialized when base is falsy', () => {
		assert.deepEqual(args_serialize({ watch: false, 'no-watch': true }), ['--no-watch']);
	});

	test('no- prefix alone', () => {
		assert.deepEqual(args_serialize({ 'no-watch': true }), ['--no-watch']);
	});

	test('prefers shortest alias when schema provided', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v', 'verb'] })
		});
		assert.deepEqual(args_serialize({ verbose: true }, schema), ['-v']);
	});

	test('prefers shortest alias for values', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o', 'out'] })
		});
		assert.deepEqual(args_serialize({ output: 'dist' }, schema), ['-o', 'dist']);
	});

	test('numbers as values', () => {
		assert.deepEqual(args_serialize({ count: 5 }), ['--count', '5']);
	});

	test('empty positionals array', () => {
		assert.deepEqual(args_serialize({ _: [] }), []);
	});

	test('values that would read back as something else take the `=` form', () => {
		assert.deepEqual(args_serialize({ n: -5, file: ['-a', 'b'], 'no-cache': 'why' }), [
			'-n=-5',
			'--file=-a',
			'--file',
			'b',
			'--no-cache=why'
		]);
	});

	test('positionals from the first that starts with a dash go last, after `--`', () => {
		assert.deepEqual(args_serialize({ _: ['a', '-x', 'b'], watch: true }), [
			'a',
			'--watch',
			'--',
			'-x',
			'b'
		]);
	});
});

describe('args_parse', () => {
	test('validates with the schema', () => {
		const schema = s.object({ watch: s.with_default(s.boolean, false) });
		const result = args_parse({ watch: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: true });
		}
	});

	test('applies defaults', () => {
		const schema = s.object({ watch: s.with_default(s.boolean, false) });
		const result = args_parse({}, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: false });
		}
	});

	test('expands aliases', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const result = args_parse({ v: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.strictEqual(result.value.verbose, true);
		}
	});

	test('strips alias keys for object', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const result = args_parse({ v: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { verbose: true });
			assert.strictEqual('v' in result.value, false);
		}
	});

	test('multiple aliases', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o', 'out'] })
		});
		const result1 = args_parse({ o: 'dist' }, schema);
		const result2 = args_parse({ out: 'dist' }, schema);
		assert.strictEqual(result1.ok, true);
		assert.strictEqual(result2.ok, true);
		if (result1.ok) assert.strictEqual(result1.value.output, 'dist');
		if (result2.ok) assert.strictEqual(result2.value.output, 'dist');
	});

	test('canonical takes precedence over alias', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const result = args_parse({ v: true, verbose: false }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.strictEqual(result.value.verbose, false);
		}
	});

	test('syncs no- prefix from base', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, true),
			'no-watch': s.with_default(s.boolean, false)
		});
		const result = args_parse({ watch: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: true, 'no-watch': false });
		}
	});

	test('syncs base from no- prefix', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, true),
			'no-watch': s.with_default(s.boolean, false)
		});
		const result = args_parse({ 'no-watch': true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: false, 'no-watch': true });
		}
	});

	test('both present - no sync needed', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, true),
			'no-watch': s.with_default(s.boolean, false)
		});
		const result = args_parse({ watch: false, 'no-watch': true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: false, 'no-watch': true });
		}
	});

	test('no- sync only for booleans', () => {
		const schema = s.object({
			count: s.with_default(s.number, 0),
			'no-count': s.with_default(s.number, 0) // weird but valid
		});
		const result = args_parse({ count: 5 }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			// Should NOT sync because no-count is not boolean
			assert.deepEqual(result.value, { count: 5, 'no-count': 0 });
		}
	});

	test('no- sync requires both keys in schema', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, true)
			// no 'no-watch' in schema
		});
		const result = args_parse({ watch: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			// Should NOT add 'no-watch' since it's not in schema
			assert.deepEqual(result.value, { watch: true });
		}
	});

	test('positionals in schema', () => {
		const schema = s.object({
			_: s.with_default_fn(s.array(s.string), () => []),
			watch: s.with_default(s.boolean, false)
		});
		const result = args_parse({ _: ['foo', 'bar'], watch: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { _: ['foo', 'bar'], watch: true });
		}
	});

	test('alias conflict with canonical key errors', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o'] }),
			o: s.with_default(s.boolean, false) // conflicts with alias
		});
		const result = args_parse({}, schema);
		assert.strictEqual(result.ok, false);
		if (!result.ok) {
			assert.include(result.issues[0]?.message, 'conflicts with canonical key');
		}
	});

	test('duplicate alias errors', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }),
			version: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const result = args_parse({}, schema);
		assert.strictEqual(result.ok, false);
		if (!result.ok) {
			assert.include(result.issues[0]?.message, 'is used by both');
		}
	});

	test('schema validation is cached', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		// Multiple parses with same schema should use cached analysis
		const result1 = args_parse({ v: true }, schema);
		const result2 = args_parse({ verbose: true }, schema);
		assert.strictEqual(result1.ok, true);
		assert.strictEqual(result2.ok, true);
	});

	test('handles optional fields', () => {
		const schema = s.object({
			name: s.optional(s.string)
		});
		const result = args_parse({}, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, {});
		}
	});

	test('returns schema validation issues for invalid values', () => {
		const schema = s.object({
			count: s.pipe(s.number, s.min_value(0))
		});
		const result = args_parse({ count: -5 }, schema);
		assert.strictEqual(result.ok, false);
		if (!result.ok) {
			// This is a validation issue, not a schema conflict
			assert.strictEqual(result.issues.length, 1);
			assert.strictEqual(result.issues[0]?.kind, 'min_value');
			assert.deepEqual(result.issues[0]?.path, ['count']);
		}
	});

	test('first alias in input wins when multiple aliases provided', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o', 'out'] })
		});
		// When both aliases are in input, first one processed wins
		// (object iteration order is insertion order in modern JS)
		const result = args_parse({ o: 'first', out: 'second' }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			// 'o' is processed first, so 'first' is used
			assert.strictEqual(result.value.output, 'first');
		}
	});

	const undefined_cases: Array<[string, Args]> = [
		['the own key after the alias', { v: true, verbose: undefined }],
		['the own key before the alias', { verbose: undefined, v: true }],
		['an earlier alias', { v: undefined, verb: true }]
	];

	test.each(undefined_cases)('an alias is kept when %s is `undefined`', (_description, args) => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v', 'verb'] })
		});
		const result = args_parse(args, schema);
		assert.ok(result.ok);
		assert.deepEqual(result.value, { verbose: true });
	});

	test('handles wrapped object schema', () => {
		const schema = s.with_default_fn(
			s.object({
				verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
			}),
			() => ({ verbose: false })
		);
		const result = args_parse({ v: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.strictEqual(result.value.verbose, true);
		}
	});

	test('no- sync works with alias expansion', () => {
		const schema = s.object({
			watch: meta(s.with_default(s.boolean, true), { aliases: ['w'] }),
			'no-watch': s.with_default(s.boolean, false)
		});
		// Use alias 'w' to set watch=true, no-watch should sync
		const result = args_parse({ w: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: true, 'no-watch': false });
		}
	});

	test('rejects unknown keys with object', () => {
		const schema = s.object({
			watch: s.with_default(s.boolean, false)
		});
		const result = args_parse({ watch: true, unknown: 'key' }, schema);
		assert.strictEqual(result.ok, false);
		if (!result.ok) {
			assert.strictEqual(result.issues.length, 1);
			assert.strictEqual(result.issues[0]?.kind, 'unknown_key');
			assert.deepEqual(result.issues[0]?.path, ['unknown']);
		}
	});

	test('positionals default is a new array on each parse', () => {
		const schema = s.object({
			_: s.with_default_fn(s.array(s.string), () => [])
		});
		const result1 = args_parse({}, schema);
		assert.strictEqual(result1.ok, true);
		if (!result1.ok) return;
		result1.value._.push('mutated');
		const result2 = args_parse({}, schema);
		assert.strictEqual(result2.ok, true);
		if (!result2.ok) return;
		assert.deepEqual(result2.value._, []);
		assert.notStrictEqual(result2.value._, result1.value._);
	});

	test('does not mutate the input args', () => {
		const schema = s.object({
			watch: meta(s.with_default(s.boolean, true), { aliases: ['w'] }),
			'no-watch': s.with_default(s.boolean, false)
		});
		const unparsed_args = { w: false };
		const result = args_parse(unparsed_args, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: false, 'no-watch': true });
		}
		assert.deepEqual(unparsed_args, { w: false });
	});

	test('output is a different object from the input args', () => {
		const schema = s.object({ watch: s.boolean });
		const unparsed_args = { watch: true };
		const result = args_parse(unparsed_args, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: true });
			assert.notStrictEqual(result.value, unparsed_args);
		}
	});

	test('output arrays are copies of the input arrays', () => {
		const schema = s.object({
			_: s.with_default_fn(s.array(s.string), () => []),
			include: meta(s.optional(s.array(s.string)), { aliases: ['i'] }),
			tag: s.optional(s.array(s.string))
		});
		const unparsed_args = argv_parse(['a', 'b', '-i', 'x', '-i', 'y', '--tag', 'p', '--tag', 'q']);
		const result = args_parse(unparsed_args, schema);
		assert.strictEqual(result.ok, true);
		if (!result.ok) return;
		const { _, include, tag } = result.value;
		assert.deepEqual(_, ['a', 'b']);
		assert.deepEqual(include, ['x', 'y']);
		assert.deepEqual(tag, ['p', 'q']);
		assert.notStrictEqual(_, unparsed_args._);
		assert.notStrictEqual(include, unparsed_args.i);
		assert.notStrictEqual(tag, unparsed_args.tag);
		_.shift();
		include!.push('z');
		tag!.length = 0;
		assert.deepEqual(unparsed_args._, ['a', 'b']);
		assert.deepEqual(unparsed_args.i, ['x', 'y']);
		assert.deepEqual(unparsed_args.tag, ['p', 'q']);
	});

	test('expands an alias set on an inner layer of the entry', () => {
		const schema = s.object({
			verbose: s.with_default(meta(s.boolean, { aliases: ['v'] }), false)
		});
		const result = args_parse({ v: true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { verbose: true });
		}
	});

	test('no- sync finds booleans under wrappers', () => {
		const schema = s.object({
			watch: s.with_default(s.optional(s.boolean), true),
			'no-watch': s.with_default(
				s.pipe(
					s.boolean,
					s.check<boolean>(() => true)
				),
				false
			)
		});
		const result = args_parse({ 'no-watch': true }, schema);
		assert.strictEqual(result.ok, true);
		if (result.ok) {
			assert.deepEqual(result.value, { watch: false, 'no-watch': true });
		}
	});

	test('conflict issues are those of args_validate_schema', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o'] }),
			o: s.with_default(s.boolean, false)
		});
		const result = args_parse({}, schema);
		const validated = args_validate_schema(schema);
		assert.strictEqual(result.ok, false);
		assert.strictEqual(validated.ok, false);
		if (!result.ok && !validated.ok) {
			assert.strictEqual(result.issues, validated.issues);
		}
	});
});

describe('args_extract_aliases', () => {
	test('extracts single alias and canonical keys', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.get('v'), 'verbose');
		assert.strictEqual(aliases.size, 1);
		assert.strictEqual(canonical_keys.has('verbose'), true);
		assert.strictEqual(canonical_keys.size, 1);
	});

	test('extracts multiple aliases for same key', () => {
		const schema = s.object({
			output: meta(s.with_default(s.string, ''), { aliases: ['o', 'out'] })
		});
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.get('o'), 'output');
		assert.strictEqual(aliases.get('out'), 'output');
		assert.strictEqual(aliases.size, 2);
		assert.strictEqual(canonical_keys.has('output'), true);
	});

	test('extracts aliases from multiple keys', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }),
			output: meta(s.with_default(s.string, ''), { aliases: ['o'] })
		});
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.get('v'), 'verbose');
		assert.strictEqual(aliases.get('o'), 'output');
		assert.strictEqual(aliases.size, 2);
		assert.strictEqual(canonical_keys.size, 2);
	});

	test('returns empty map when no aliases', () => {
		const schema = s.object({
			verbose: s.with_default(s.boolean, false),
			output: s.with_default(s.string, '')
		});
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.size, 0);
		assert.strictEqual(canonical_keys.size, 2); // Still has canonical keys
	});

	test('handles wrapped schemas (optional, default)', () => {
		const schema = s.object({
			verbose: meta(s.optional(s.boolean), { aliases: ['v'] }),
			output: meta(s.with_default(s.string, 'dist'), { aliases: ['o'] })
		});
		const { aliases } = args_extract_aliases(schema);
		assert.strictEqual(aliases.get('v'), 'verbose');
		assert.strictEqual(aliases.get('o'), 'output');
	});

	test('reads aliases on any wrapper layer, the outermost first', () => {
		const schema = s.object({
			verbose: s.optional(meta(s.boolean, { aliases: ['v'] })),
			output: meta(s.with_default(meta(s.string, { aliases: ['inner'] }), ''), {
				aliases: ['o']
			}),
			watch: s.with_default(
				s.pipe(
					meta(s.boolean, { aliases: ['w'] }),
					s.check<boolean>(() => true)
				),
				false
			)
		});
		const { aliases } = args_extract_aliases(schema);
		assert.deepEqual(
			[...aliases],
			[
				['v', 'verbose'],
				['o', 'output'],
				['w', 'watch']
			]
		);
	});

	test('reads entries under wrappers of the object schema', () => {
		const schema = s.optional(
			s.pipe(
				s.object({ verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }) }),
				s.check<{ verbose: boolean }>(() => true)
			)
		);
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.get('v'), 'verbose');
		assert.deepEqual([...canonical_keys], ['verbose']);
	});

	test('handles non-object schema gracefully', () => {
		const schema = s.string;
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.size, 0);
		assert.strictEqual(canonical_keys.size, 0);
	});

	test('canonical_keys includes keys without aliases', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] }),
			watch: s.with_default(s.boolean, false), // no alias
			output: s.with_default(s.string, '') // no alias
		});
		const { aliases, canonical_keys } = args_extract_aliases(schema);
		assert.strictEqual(aliases.size, 1);
		assert.strictEqual(canonical_keys.size, 3);
		assert.strictEqual(canonical_keys.has('verbose'), true);
		assert.strictEqual(canonical_keys.has('watch'), true);
		assert.strictEqual(canonical_keys.has('output'), true);
	});

	test('returns copies that are safe to mutate', () => {
		const schema = s.object({
			verbose: meta(s.with_default(s.boolean, false), { aliases: ['v'] })
		});
		const result1 = args_extract_aliases(schema);
		// Mutate the returned collections
		result1.aliases.set('x', 'verbose');
		result1.canonical_keys.add('mutated');

		// Get fresh extraction - should not be affected
		const result2 = args_extract_aliases(schema);
		assert.strictEqual(result2.aliases.has('x'), false);
		assert.strictEqual(result2.canonical_keys.has('mutated'), false);
		assert.strictEqual(result2.aliases.size, 1);
		assert.strictEqual(result2.canonical_keys.size, 1);
	});
});

describe('argv_parse', () => {
	// Table-driven tests for simple input → output cases
	// Format: [description, input, expected output]
	const basic_cases: Array<[string, Array<string>, Record<string, unknown>]> = [
		// Basic functionality
		['empty argv', [], { _: [] }],
		['positional arguments', ['foo', 'bar', 'baz'], { _: ['foo', 'bar', 'baz'] }],

		// Long flags
		['long flag boolean', ['--watch'], { _: [], watch: true }],
		['long flag with value', ['--output', 'dist'], { _: [], output: 'dist' }],
		['long flag with equals', ['--output=dist'], { _: [], output: 'dist' }],
		['long flag negation', ['--no-watch'], { _: [], watch: false }],
		['--no- sets empty key to false', ['--no-'], { _: [], '': false }],
		['multiple long flags', ['--a', '--b', '--c'], { _: [], a: true, b: true, c: true }],

		// Short flags
		['short flag boolean', ['-v'], { _: [], v: true }],
		['short flag with value', ['-o', 'dist'], { _: [], o: 'dist' }],
		['combined short flags', ['-abc'], { _: [], a: true, b: true, c: true }],
		['combined short flags with value', ['-abc', 'value'], { _: [], a: true, b: true, c: 'value' }],
		['short flag with equals', ['-o=dist'], { _: [], o: 'dist' }],
		['combined short flags with equals', ['-abc=value'], { _: [], a: true, b: true, c: 'value' }],
		[
			'multiple combined short flag groups',
			['-abc', '-def'],
			{ _: [], a: true, b: true, c: true, d: true, e: true, f: true }
		],
		[
			'combined flags with value then more flags',
			['-abc', 'val', '-def'],
			{ _: [], a: true, b: true, c: 'val', d: true, e: true, f: true }
		],

		// Numeric coercion
		['coerces integer', ['--count', '123'], { _: [], count: 123 }],
		['coerces float', ['--ratio', '3.14'], { _: [], ratio: 3.14 }],
		['coerces scientific notation', ['--big', '1e5'], { _: [], big: 100000 }],
		['coerces negative with equals', ['--val=-5'], { _: [], val: -5 }],
		['coerces leading zeros', ['--port', '007'], { _: [], port: 7 }],
		['coerces hex', ['--val', '0x10'], { _: [], val: 16 }],
		['coerces octal', ['--val', '0o10'], { _: [], val: 8 }],
		['coerces binary', ['--val', '0b10'], { _: [], val: 2 }],
		['coerces small decimal', ['--val', '0.0000001'], { _: [], val: 1e-7 }],
		['coerces decimal without leading zero', ['--val', '.5'], { _: [], val: 0.5 }],
		['coerces MAX_SAFE_INTEGER', ['--val', '9007199254740991'], { _: [], val: 9007199254740991 }],
		['keeps non-numeric string', ['--name', 'hello'], { _: [], name: 'hello' }],
		['keeps mixed alphanumeric', ['--id', '123abc'], { _: [], id: '123abc' }],
		['keeps Infinity as string', ['--val', 'Infinity'], { _: [], val: 'Infinity' }],
		['keeps NaN as string', ['--val', 'NaN'], { _: [], val: 'NaN' }],
		['keeps boolean-like true as string', ['--flag', 'true'], { _: [], flag: 'true' }],
		['keeps boolean-like false as string', ['--flag', 'false'], { _: [], flag: 'false' }],

		// -- separator
		[
			'-- stops flag parsing',
			['--watch', '--', '--not-a-flag'],
			{ _: ['--not-a-flag'], watch: true }
		],
		[
			'everything after -- is positional',
			['--', '-a', '--bee', 'cee'],
			{ _: ['-a', '--bee', 'cee'] }
		],
		['-- alone', ['--'], { _: [] }],

		// Mixed positionals and flags
		[
			'positionals before and after flags',
			['src', '--output', 'dist', 'lib'],
			{ _: ['src', 'lib'], output: 'dist' }
		],
		[
			'flag followed by flag (no value)',
			['--watch', '--verbose'],
			{ _: [], watch: true, verbose: true }
		],
		['flag at end with no value', ['foo', '--watch'], { _: ['foo'], watch: true }],

		// Repeated flags (arrays)
		[
			'repeated long flags become array',
			['--file', 'a.ts', '--file', 'b.ts'],
			{ _: [], file: ['a.ts', 'b.ts'] }
		],
		[
			'repeated short flags become array',
			['-f', 'a.ts', '-f', 'b.ts'],
			{ _: [], f: ['a.ts', 'b.ts'] }
		],
		['three repeated flags', ['--x', '1', '--x', '2', '--x', '3'], { _: [], x: [1, 2, 3] }],

		// Special characters in flag names
		['dots in flag name', ['--foo.bar'], { _: [], 'foo.bar': true }],
		['underscores in flag name', ['--foo_bar'], { _: [], foo_bar: true }],
		['dots in flag name with value', ['--config.path', '/tmp'], { _: [], 'config.path': '/tmp' }],

		// Multiple equals signs
		['multiple equals in value', ['--config=key=value'], { _: [], config: 'key=value' }],
		['multiple equals in short flag value', ['-f=a=b=c'], { _: [], f: 'a=b=c' }],
		['value that looks like flag after =', ['--cmd=--help'], { _: [], cmd: '--help' }],

		// Numeric flags
		['zero as short flag', ['-0'], { _: [], '0': true }],
		['zero as long flag', ['--0'], { _: [], '0': true }],
		['numeric combined short flags', ['-123'], { _: [], '1': true, '2': true, '3': true }],

		// Positional edge cases
		['equals sign in positional preserved', ['foo=bar'], { _: ['foo=bar'] }],
		['single dash is ignored', ['-'], { _: [] }],
		['empty string as positional', ['foo', '', 'bar'], { _: ['foo', '', 'bar'] }],

		// Unicode
		['unicode value', ['--flag', '日本語'], { _: [], flag: '日本語' }],
		['unicode flag name', ['--フラグ'], { _: [], フラグ: true }],

		// Value starting with equals
		['value starting with equals', ['--flag', '=value'], { _: [], flag: '=value' }],
		['equals-equals value', ['--flag==value'], { _: [], flag: '=value' }],

		// Whitespace in values
		['preserves leading/trailing spaces', ['--flag', '  spaces  '], { _: [], flag: '  spaces  ' }],

		// Mixed repeated flags (boolean then value)
		[
			'mixed repeated flag becomes array',
			['--flag', '--flag=value'],
			{ _: [], flag: [true, 'value'] }
		],

		// Negative number after -- is positional
		['negative number after -- is positional string', ['--', '-5'], { _: ['-5'] }]
	];

	test.each(basic_cases)('%s', (_description, input, expected) => {
		assert.deepEqual(argv_parse(input), expected);
	});

	// Special JS property names - tested separately because object literal syntax
	// doesn't allow __proto__ as a normal property
	/* eslint-disable no-proto, @typescript-eslint/dot-notation */
	describe('special property names (Object.create(null))', () => {
		test('__proto__ as flag name', () => {
			const result = argv_parse(['--__proto__', 'value']);
			assert.deepEqual(result._, []);
			assert.strictEqual(result['__proto__'], 'value');
			assert.include(Object.keys(result), '__proto__');
		});

		test('constructor as flag name', () => {
			const result = argv_parse(['--constructor', 'test']);
			assert.deepEqual(result._, []);
			assert.strictEqual(result['constructor'], 'test' as any);
		});

		test('no prototype pollution', () => {
			argv_parse(['--__proto__', 'polluted']);
			assert.isUndefined(({} as Record<string, unknown>).polluted);
		});
	});
	/* eslint-enable no-proto, @typescript-eslint/dot-notation */

	// Empty equals tests (differs from mri: we return '' not true)
	const empty_equals_cases: Array<[string, Array<string>, Record<string, unknown>]> = [
		['long flag with empty equals', ['--output='], { _: [], output: '' }],
		['short flag with empty equals', ['-f='], { _: [], f: '' }],
		['combined short flags with empty equals', ['-abc='], { _: [], a: true, b: true, c: '' }],
		[
			'empty equals with next arg (next is positional)',
			['--flag=', 'next'],
			{ _: ['next'], flag: '' }
		],
		['empty equals followed by flag', ['--flag=', '-v'], { _: [], flag: '', v: true }],
		[
			'multiple flags with empty equals',
			['--foo=', '--bar=', '--baz=value'],
			{ _: [], foo: '', bar: '', baz: 'value' }
		],
		[
			'empty equals then -- separator',
			['--flag=', '--', 'positional'],
			{ _: ['positional'], flag: '' }
		],
		[
			'repeated flag with empty equals',
			['--flag=', '--flag=value', '--flag='],
			{ _: [], flag: ['', 'value', ''] }
		],
		['empty string as flag value (space syntax)', ['--name', ''], { _: [], name: '' }],
		[
			'empty string preserved (not coerced to 0)',
			['--flag', '', '--other'],
			{ _: [], flag: '', other: true }
		]
	];

	describe('empty equals (differs from mri)', () => {
		test.each(empty_equals_cases)('%s', (_description, input, expected) => {
			assert.deepEqual(argv_parse(input), expected);
		});
	});

	// mri compatibility - intentional differences
	const mri_diff_cases: Array<[string, Array<string>, Record<string, unknown>, string]> = [
		[
			'triple dash creates flag with dash prefix',
			['---flag'],
			{ _: [], '-flag': true },
			'mri strips ALL dashes'
		],
		[
			'quadruple dash creates flag with double-dash prefix',
			['----flag'],
			{ _: [], '--flag': true },
			'mri strips ALL dashes'
		],
		['triple dash alone', ['---'], { _: [], '-': true }, 'mri ignores'],
		['quadruple dash alone', ['----'], { _: [], '--': true }, 'mri ignores'],
		[
			'--=value sets empty key to value',
			['--=value'],
			{ _: [], '': 'value' },
			'mri treats =value as flag name'
		],
		['double negation', ['--no-no-watch'], { _: [], 'no-watch': false }, 'strips one no- prefix']
	];

	describe('mri differences (intentional)', () => {
		test.each(mri_diff_cases)('%s', (_description, input, expected, _mri_behavior) => {
			assert.deepEqual(argv_parse(input), expected);
		});
	});

	// Dash handling edge cases
	const dash_cases: Array<[string, Array<string>, Record<string, unknown>]> = [
		['dash in combined short flags', ['-a-b'], { _: [], a: true, '-': true, b: true }],
		['single dash after flag (ignored, flag is boolean)', ['--flag', '-'], { _: [], flag: true }],
		['double dash after flag stops parsing', ['--flag', '--'], { _: [], flag: true }],
		[
			'negative number as arg is treated as flag',
			['--count', '-5'],
			{ _: [], count: true, '5': true }
		]
	];

	describe('dash handling', () => {
		test.each(dash_cases)('%s', (_description, input, expected) => {
			assert.deepEqual(argv_parse(input), expected);
		});
	});

	// Complex real-world examples (keep as individual tests for clarity)
	describe('real-world patterns', () => {
		test('gro-like task invocation', () => {
			assert.deepEqual(argv_parse(['test', '--watch', '-v', 'src/*.test.ts']), {
				_: ['test'],
				watch: true,
				v: 'src/*.test.ts'
			});
		});

		test('build command with multiple flags', () => {
			assert.deepEqual(
				argv_parse(['build', '--no-minify', '--output', 'dist', '--format', 'esm']),
				{
					_: ['build'],
					minify: false,
					output: 'dist',
					format: 'esm'
				}
			);
		});

		test('forwarded args pattern', () => {
			assert.deepEqual(argv_parse(['eslint', '--fix', '--ext', '.ts']), {
				_: ['eslint'],
				fix: true,
				ext: '.ts'
			});
		});

		test('mixed positionals and flags (flag takes next non-flag as value)', () => {
			assert.deepEqual(argv_parse(['foo', '--watch', 'bar', '-v']), {
				_: ['foo'],
				watch: 'bar',
				v: true
			});
		});
	});

	// Round-trip tests with args_serialize
	describe('round-trip with args_serialize', () => {
		const round_trip_cases: Array<[string, Args]> = [
			['simple args', { _: ['foo', 'bar'], watch: true, count: 5 }],
			['complex args', { _: ['src'], verbose: true, output: 'dist', count: 42 }],
			['repeated flags', { _: [], file: ['a.ts', 'b.ts', 'c.ts'] }],
			['only positionals', { _: ['src', 'lib', 'test'] }],
			['empty args', {}],
			['negative number', { _: [], n: -5, count: -5 }],
			['value starting with a dash', { _: [], file: ['-a', 'b', '--c', '-'] }],
			['positional starting with a dash', { _: ['a', '-x', 'b', '--', '-'], verbose: true }],
			['value of a `no-` key', { _: [], 'no-cache': 'why', 'no-retry': [1, 2] }]
		];

		test.each(round_trip_cases)('%s', (_description, original) => {
			const serialized = args_serialize(original);
			const reparsed = argv_parse(serialized);
			// Empty args get _ array added by argv_parse
			const expected = '_' in original ? original : { _: [], ...original };
			assert.deepEqual(reparsed, expected);
		});

		test('no- prefix round-trip (becomes negated base flag)', () => {
			// --no-watch becomes {watch: false}, not {no-watch: true}
			const original = { _: [] as Array<string>, 'no-watch': true };
			const serialized = args_serialize(original);
			assert.deepEqual(serialized, ['--no-watch']);
			const reparsed = argv_parse(serialized);
			assert.strictEqual(reparsed.watch, false);
			assert.isUndefined(reparsed['no-watch']);
		});

		test('string values with spaces round-trip correctly', () => {
			const original = { _: [] as Array<string>, message: 'hello world' };
			const serialized = args_serialize(original);
			assert.deepEqual(serialized, ['--message', 'hello world']);
			const reparsed = argv_parse(serialized);
			assert.strictEqual(reparsed.message, 'hello world');
		});
	});
});
