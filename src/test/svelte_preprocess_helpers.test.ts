import { test, assert, describe } from 'vitest';
import { compile, parse } from 'svelte/compiler';
import type { Expression, ImportDeclaration } from 'estree';

import {
	find_attribute,
	evaluate_static_expr,
	extract_static_string,
	try_extract_conditional_chain,
	build_static_bindings,
	resolve_component_names,
	generate_import_lines,
	find_import_insert_position,
	has_identifier_in_tree,
	remove_import_declaration,
	remove_import_specifier,
	handle_preprocess_error,
	escape_svelte_text,
	type PreprocessImportInfo
} from '#lib/svelte_preprocess_helpers.ts';

describe('evaluate_static_expr', () => {
	test('returns value for string literal', () => {
		assert.equal(evaluate_static_expr({ type: 'Literal', value: 'hello' }), 'hello');
	});

	test('returns null for number literal', () => {
		assert.equal(evaluate_static_expr({ type: 'Literal', value: 42 }), null);
	});

	test('returns null for boolean literal', () => {
		assert.equal(evaluate_static_expr({ type: 'Literal', value: true }), null);
	});

	test('returns null for null literal', () => {
		assert.equal(evaluate_static_expr({ type: 'Literal', value: null }), null);
	});

	test('returns cooked value for template literal without interpolation', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'TemplateLiteral',
				expressions: [],
				quasis: [{ type: 'TemplateElement', tail: true, value: { cooked: 'hello', raw: 'hello' } }]
			}),
			'hello'
		);
	});

	test('returns null for template literal with interpolation', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'TemplateLiteral',
				expressions: [{ type: 'Identifier', name: 'x' }],
				quasis: [
					{ type: 'TemplateElement', tail: false, value: { cooked: 'a', raw: 'a' } },
					{ type: 'TemplateElement', tail: true, value: { cooked: 'b', raw: 'b' } }
				]
			}),
			null
		);
	});

	test('concatenates string literals with +', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '+',
				left: { type: 'Literal', value: 'hello ' },
				right: { type: 'Literal', value: 'world' }
			}),
			'hello world'
		);
	});

	test('handles nested concatenation', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '+',
				left: {
					type: 'BinaryExpression',
					operator: '+',
					left: { type: 'Literal', value: 'a' },
					right: { type: 'Literal', value: 'b' }
				},
				right: { type: 'Literal', value: 'c' }
			}),
			'abc'
		);
	});

	test('returns null when left side of concat is dynamic', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '+',
				left: { type: 'Identifier', name: 'x' },
				right: { type: 'Literal', value: 'b' }
			}),
			null
		);
	});

	test('returns null for non-plus binary operator', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '-',
				left: { type: 'Literal', value: 'a' },
				right: { type: 'Literal', value: 'b' }
			}),
			null
		);
	});

	test('returns null when right side of concat is dynamic', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '+',
				left: { type: 'Literal', value: 'a' },
				right: { type: 'Identifier', name: 'x' }
			}),
			null
		);
	});

	test('concatenates string literal with template literal', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '+',
				left: { type: 'Literal', value: 'hello ' },
				right: {
					type: 'TemplateLiteral',
					expressions: [],
					quasis: [
						{ type: 'TemplateElement', tail: true, value: { cooked: 'world', raw: 'world' } }
					]
				}
			}),
			'hello world'
		);
	});

	test('returns value for empty string literal', () => {
		assert.equal(evaluate_static_expr({ type: 'Literal', value: '' }), '');
	});

	test('returns null for call expression', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'CallExpression',
				callee: { type: 'Identifier', name: 'fn' }
			} as Expression),
			null
		);
	});

	test('returns null for identifier', () => {
		assert.equal(evaluate_static_expr({ type: 'Identifier', name: 'x' }), null);
	});

	test('falls back to raw when cooked is null', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'TemplateLiteral',
				expressions: [],
				quasis: [{ type: 'TemplateElement', tail: true, value: { cooked: null, raw: '\\x41' } }]
			}),
			'\\x41'
		);
	});

	test('returns null for PrivateIdentifier on left side of binary +', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'BinaryExpression',
				operator: '+',
				left: { type: 'PrivateIdentifier', name: 'x' },
				right: { type: 'Literal', value: 'b' }
			} as unknown as Expression),
			null
		);
	});

	test('resolves identifier from bindings', () => {
		const bindings = new Map([['x', 'hello']]);
		assert.equal(evaluate_static_expr({ type: 'Identifier', name: 'x' }, bindings), 'hello');
	});

	test('returns null for identifier not in bindings', () => {
		const bindings = new Map([['y', 'hello']]);
		assert.equal(evaluate_static_expr({ type: 'Identifier', name: 'x' }, bindings), null);
	});

	test('returns null for identifier without bindings', () => {
		assert.equal(evaluate_static_expr({ type: 'Identifier', name: 'x' }), null);
	});

	test('resolves identifier in binary concat', () => {
		const bindings = new Map([['x', 'hello']]);
		assert.equal(
			evaluate_static_expr(
				{
					type: 'BinaryExpression',
					operator: '+',
					left: { type: 'Identifier', name: 'x' },
					right: { type: 'Literal', value: ' world' }
				},
				bindings
			),
			'hello world'
		);
	});

	test('resolves template literal with identifier interpolation', () => {
		const bindings = new Map([['name', 'world']]);
		assert.equal(
			evaluate_static_expr(
				{
					type: 'TemplateLiteral',
					expressions: [{ type: 'Identifier', name: 'name' }],
					quasis: [
						{ type: 'TemplateElement', tail: false, value: { cooked: 'hello ', raw: 'hello ' } },
						{ type: 'TemplateElement', tail: true, value: { cooked: '!', raw: '!' } }
					]
				},
				bindings
			),
			'hello world!'
		);
	});

	test('returns null for template literal with unresolvable interpolation', () => {
		const bindings = new Map([['other', 'value']]);
		assert.equal(
			evaluate_static_expr(
				{
					type: 'TemplateLiteral',
					expressions: [{ type: 'Identifier', name: 'name' }],
					quasis: [
						{ type: 'TemplateElement', tail: false, value: { cooked: 'hello ', raw: 'hello ' } },
						{ type: 'TemplateElement', tail: true, value: { cooked: '', raw: '' } }
					]
				},
				bindings
			),
			null
		);
	});

	test('resolves template literal with multiple interpolations', () => {
		const bindings = new Map([
			['greeting', 'hello'],
			['name', 'world']
		]);
		assert.equal(
			evaluate_static_expr(
				{
					type: 'TemplateLiteral',
					expressions: [
						{ type: 'Identifier', name: 'greeting' },
						{ type: 'Identifier', name: 'name' }
					],
					quasis: [
						{ type: 'TemplateElement', tail: false, value: { cooked: '', raw: '' } },
						{ type: 'TemplateElement', tail: false, value: { cooked: ' ', raw: ' ' } },
						{ type: 'TemplateElement', tail: true, value: { cooked: '!', raw: '!' } }
					]
				},
				bindings
			),
			'hello world!'
		);
	});

	test('resolves template literal with literal expression', () => {
		assert.equal(
			evaluate_static_expr({
				type: 'TemplateLiteral',
				expressions: [{ type: 'Literal', value: 'world' }],
				quasis: [
					{ type: 'TemplateElement', tail: false, value: { cooked: 'hello ', raw: 'hello ' } },
					{ type: 'TemplateElement', tail: true, value: { cooked: '', raw: '' } }
				]
			}),
			'hello world'
		);
	});
});

describe('extract_static_string', () => {
	test('returns null for boolean true', () => {
		assert.equal(extract_static_string(true), null);
	});

	test('returns text data for single Text array', () => {
		assert.equal(extract_static_string([{ type: 'Text', data: 'hello' }] as any), 'hello');
	});

	test('returns empty string for single empty Text', () => {
		assert.equal(extract_static_string([{ type: 'Text', data: '' }] as any), '');
	});

	test('returns null for empty array', () => {
		assert.equal(extract_static_string([] as any), null);
	});

	test('returns null for mixed Text and ExpressionTag', () => {
		assert.equal(
			extract_static_string([
				{ type: 'Text', data: 'a ' },
				{ type: 'ExpressionTag', expression: { type: 'Identifier', name: 'x' } }
			] as any),
			null
		);
	});

	test('evaluates ExpressionTag with string literal', () => {
		assert.equal(
			extract_static_string({
				type: 'ExpressionTag',
				expression: { type: 'Literal', value: 'hello' }
			} as any),
			'hello'
		);
	});

	test('returns null for ExpressionTag with null literal', () => {
		assert.equal(
			extract_static_string({
				type: 'ExpressionTag',
				expression: { type: 'Literal', value: null }
			} as any),
			null
		);
	});

	test('returns null for ExpressionTag with dynamic expression', () => {
		assert.equal(
			extract_static_string({
				type: 'ExpressionTag',
				expression: { type: 'Identifier', name: 'x' }
			} as any),
			null
		);
	});

	test('returns null for array with multiple Text nodes', () => {
		assert.equal(
			extract_static_string([
				{ type: 'Text', data: 'a' },
				{ type: 'Text', data: 'b' }
			] as any),
			null
		);
	});

	// Svelte parses content="{expr}" (quoted) as an array-wrapped ExpressionTag,
	// vs content={expr} (unquoted) as a bare ExpressionTag. The array form is
	// not delegated to evaluate_static_expr — only bare ExpressionTags are.
	test('returns null for array with single ExpressionTag', () => {
		assert.equal(
			extract_static_string([
				{ type: 'ExpressionTag', expression: { type: 'Literal', value: 'hello' } }
			] as any),
			null
		);
	});

	test('evaluates ExpressionTag with binary concat expression', () => {
		assert.equal(
			extract_static_string({
				type: 'ExpressionTag',
				expression: {
					type: 'BinaryExpression',
					operator: '+',
					left: { type: 'Literal', value: 'hello ' },
					right: { type: 'Literal', value: 'world' }
				}
			} as any),
			'hello world'
		);
	});

	test('resolves identifier via bindings', () => {
		const bindings = new Map([['msg', 'hello']]);
		assert.equal(
			extract_static_string(
				{
					type: 'ExpressionTag',
					expression: { type: 'Identifier', name: 'msg' }
				} as any,
				bindings
			),
			'hello'
		);
	});

	test('returns null for identifier without bindings', () => {
		assert.equal(
			extract_static_string({
				type: 'ExpressionTag',
				expression: { type: 'Identifier', name: 'msg' }
			} as any),
			null
		);
	});
});

/** Declarations that have the type `type` in an annotation, and don't declare its name. */
const type_uses = (type: string): Array<[label: string, instance: string, template: string]> => [
	['a variable', `let a: ${type} | undefined = $state();`, ''],
	['destructured props', `let {a = $bindable()}: {a?: ${type}} = $props();`, ''],
	['a nested type', `let {a}: {a: Array<{b: ${type}}>} = $props();`, ''],
	['a `var` in a block', `if (ok) { var {a}: {a: ${type}} = other; }`, ''],
	['a parameter in a default value', `let {a = (b: ${type}) => b} = $props();`, ''],
	['a snippet parameter', '', `{#snippet s(a: ${type})}{a}{/snippet}`],
	['an optional snippet parameter', '', `{#snippet s(a?: ${type})}{a}{/snippet}`],
	['a snippet parameter with a default', '', `{#snippet s(a: ${type} = b)}{a}{/snippet}`],
	['a destructured snippet parameter', '', `{#snippet s({a}: {a: ${type}})}{a}{/snippet}`],
	['an each item', '', `{#each items as a: ${type}}{a}{/each}`],
	['a destructured each item', '', `{#each items as {a}: {a: ${type}}}{a}{/each}`],
	['an await value', '', `{#await p then a: ${type}}{a}{/await}`],
	['an await error', '', `{#await p}{:catch a: ${type}}{a}{/await}`],
	['a const tag', '', `{#if ok}{@const a: ${type} = b}{a}{/if}`],
	['a destructured const tag', '', `{#if ok}{@const {a}: {a: ${type}} = b}{a}{/if}`]
];

describe('build_static_bindings', () => {
	test('resolves const string literal', () => {
		const ast = parse(
			`<script lang="ts">
	const msg = 'hello';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('msg'), 'hello');
	});

	test('resolves const template literal', () => {
		const ast = parse(
			`<script lang="ts">
	const msg = \`hello world\`;
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('msg'), 'hello world');
	});

	test('resolves chained const references', () => {
		const ast = parse(
			`<script lang="ts">
	const a = 'hello';
	const b = a;
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('a'), 'hello');
		assert.equal(bindings.get('b'), 'hello');
	});

	test('resolves const concatenation with identifier', () => {
		const ast = parse(
			`<script lang="ts">
	const prefix = 'hello';
	const msg = prefix + ' world';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('msg'), 'hello world');
	});

	test('resolves template literal with interpolated const', () => {
		const ast = parse(
			`<script lang="ts">
	const name = 'world';
	const msg = \`hello \${name}\`;
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('msg'), 'hello world');
	});

	test('skips let declarations', () => {
		const ast = parse(
			`<script lang="ts">
	let msg = 'hello';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('msg'), false);
	});

	test('skips dynamic initializers', () => {
		const ast = parse(
			`<script lang="ts">
	const el = document.getElementById('x');
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('el'), false);
	});

	test('skips destructuring patterns', () => {
		const ast = parse(
			`<script lang="ts">
	const {a} = {a: 'hello'};
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('a'), false);
	});

	test('skips const without initializer', () => {
		// TypeScript `declare const` has no init
		const ast = parse(
			`<script lang="ts">
	declare const x: string;
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('x'), false);
	});

	test('resolves number const to nothing (not a string)', () => {
		const ast = parse(
			`<script lang="ts">
	const x = 42;
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('x'), false);
	});

	test('resolves from both instance and module scripts', () => {
		const ast = parse(
			`<script module>
	const a = 'from module';
</script>
<script lang="ts">
	const b = 'from instance';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('a'), 'from module');
		assert.equal(bindings.get('b'), 'from instance');
	});

	test('returns empty map when no scripts', () => {
		const ast = parse(`<p>No script</p>`, { modern: true });
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.size, 0);
	});

	test('skips imports and non-const statements', () => {
		const ast = parse(
			`<script lang="ts">
	import Foo from './Foo.svelte';
	const msg = 'hello';
	function fn() { return 'world'; }
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.size, 1);
		assert.equal(bindings.get('msg'), 'hello');
	});

	test('does not resolve forward references', () => {
		const ast = parse(
			`<script lang="ts">
	const a = b;
	const b = 'hello';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('a'), false);
		assert.equal(bindings.get('b'), 'hello');
	});

	test('resolves multiple const in same declaration', () => {
		const ast = parse(
			`<script lang="ts">
	const a = 'hello', b = 'world';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('a'), 'hello');
		assert.equal(bindings.get('b'), 'world');
	});

	test('resolves template with multiple interpolations', () => {
		const ast = parse(
			`<script lang="ts">
	const first = 'hello';
	const last = 'world';
	const msg = \`\${first} \${last}!\`;
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('msg'), 'hello world!');
	});

	test('skips rune declarations like $state', () => {
		const ast = parse(
			`<script lang="ts">
	const msg = $state('hello');
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.has('msg'), false);
	});

	test('skips $derived declarations', () => {
		const ast = parse(
			`<script lang="ts">
	const base = 'hello';
	const msg = $derived(base + ' world');
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('base'), 'hello');
		assert.equal(bindings.has('msg'), false);
	});

	test('resolves exported consts', () => {
		const ast = parse(
			`<script module>
	export const a = 'from module';
</script>
<script lang="ts">
	export const b = 'from instance';
</script>`,
			{ modern: true }
		);
		const bindings = build_static_bindings(ast);
		assert.equal(bindings.get('a'), 'from module');
		assert.equal(bindings.get('b'), 'from instance');
	});

	test('resolves a module const in the instance script', () => {
		const ast = parse(
			`<script module>
	const a = 'hello';
</script>
<script lang="ts">
	const b = a + ' world';
</script>`,
			{ modern: true }
		);
		assert.equal(build_static_bindings(ast).get('b'), 'hello world');
	});

	test('does not resolve an instance const in the module script', () => {
		const ast = parse(
			`<script module>
	const b = a;
</script>
<script lang="ts">
	const a = 'hello';
</script>`,
			{ modern: true }
		);
		assert.isFalse(build_static_bindings(ast).has('b'));
	});

	const instance_shadows: Array<
		[label: string, declaration: string, expected: string | undefined]
	> = [
		['a static const', `const label = 'instance';`, 'instance'],
		['an exported static const', `export const label = 'instance';`, 'instance'],
		['a dynamic const', `const label = get_label();`, undefined],
		['a let', `let label = 'instance';`, undefined],
		['an exported let', `export let label = 'instance';`, undefined],
		['a destructured prop', `const {text: label = 'instance'} = $props();`, undefined],
		['a rest prop', `const {...label} = $props();`, undefined],
		['a var in a block', `if (ok) { var label = 'instance'; }`, undefined],
		['a var in a loop head', `for (var label of labels) {}`, undefined],
		['a let in a block', `if (ok) { let label = 1; }`, 'module'],
		['a function', `function label() {}`, undefined],
		['a class', `class label {}`, undefined],
		['an import', `import {text as label} from './text.ts';`, undefined],
		['a destructured key of that name', `const {label: text} = $props();`, 'module'],
		['an import exported under that name', `import {label as text} from './text.ts';`, 'module']
	];
	test.each(instance_shadows)(
		'instance declaration over a module const: %s',
		(_label, declaration, expected) => {
			const ast = parse(
				`<script module>
	const label = 'module';
</script>
<script lang="ts">
	${declaration}
</script>`,
				{ modern: true }
			);
			assert.strictEqual(build_static_bindings(ast).get('label'), expected);
		}
	);

	const template_shadows: Array<[label: string, template: string]> = [
		['each item', `{#each labels as label}<Mdz content={label} />{/each}`],
		['each destructured item', `{#each labels as {text: label}}<Mdz content={label} />{/each}`],
		['each index', `{#each labels as l, label}<Mdz content={label} />{/each}`],
		['snippet parameter', `{#snippet row(label: string)}<Mdz content={label} />{/snippet}`],
		['snippet default parameter', `{#snippet row(label = 'x')}<Mdz content={label} />{/snippet}`],
		['snippet name', `<List>{#snippet label()}{/snippet}<Mdz content={label} /></List>`],
		['await value', `{#await promise then label}<Mdz content={label} />{/await}`],
		['await error', `{#await promise}{:catch label}<Mdz content={label} />{/await}`],
		['@const', `{#if ok}{@const label = get()}<Mdz content={label} />{/if}`],
		['declaration tag', `{#if ok}{let label = get()}<Mdz content={label} />{/if}`],
		['let directive', `<List let:label><Mdz content={label} /></List>`],
		['aliased let directive', `<List let:item={label}><Mdz content={label} /></List>`],
		['destructured let directive', `<List let:item={{label}}><Mdz content={label} /></List>`]
	];
	test.each(template_shadows)(
		'leaves out a const the template declares again: %s',
		(_label, template) => {
			const ast = parse(
				`<script lang="ts">
	const label = 'hi';
	const other = label + '!';
</script>
${template}`,
				{ modern: true }
			);
			assert.deepEqual([...build_static_bindings(ast)], [['other', 'hi!']]);
		}
	);

	test.each(type_uses('typeof label'))(
		'keeps a const that a declaration has only in its type: %s',
		(_label, instance, template) => {
			const source = `<script module lang="ts">const label = 'hi';</script>
<script lang="ts">${instance}</script>
${template}`;
			compile(source, { generate: false }); // Svelte allows it
			const bindings = build_static_bindings(parse(source, { modern: true }));
			assert.deepEqual([...bindings], [['label', 'hi']]);
		}
	);

	test('leaves out a const that is declared again beside a type that has its name', () => {
		const ast = parse(
			`<script lang="ts">const label = 'hi';</script>
{#snippet s({a: label}: {a: typeof label})}{label}{/snippet}`,
			{ modern: true }
		);
		assert.equal(build_static_bindings(ast).size, 0);
	});

	const template_references: Array<[label: string, template: string]> = [
		['each expression', `{#each label as l, i (label)}{l}{i}{/each}`],
		['each key that is renamed', `{#each labels as {label: text}}{text}{/each}`],
		['@const value', `{#if label}{@const x = label}{x}{/if}`],
		['let directive that is renamed', `<List let:label={item}>{item}</List>`],
		['a key in a parameter type', `{#snippet row(item: {label: string})}{item.label}{/snippet}`],
		[
			'a local of an event handler',
			`<button onclick={() => { const label = 1; f(label); }}>x</button>`
		]
	];
	test.each(template_references)(
		'keeps a const the template only reads or names: %s',
		(_label, template) => {
			const ast = parse(
				`<script lang="ts">
	const label = 'hi';
</script>
${template}`,
				{ modern: true }
			);
			assert.strictEqual(build_static_bindings(ast).get('label'), 'hi');
		}
	);
});

describe('find_attribute', () => {
	test('finds attribute by name', () => {
		const node = {
			attributes: [
				{ type: 'Attribute', name: 'content', value: 'test' },
				{ type: 'Attribute', name: 'class', value: 'foo' }
			]
		} as any;
		const result = find_attribute(node, 'content');
		assert.equal(result?.name, 'content');
	});

	test('returns undefined when attribute not found', () => {
		const node = {
			attributes: [{ type: 'Attribute', name: 'class', value: 'foo' }]
		} as any;
		assert.equal(find_attribute(node, 'content'), undefined);
	});

	test('skips SpreadAttribute nodes', () => {
		const node = {
			attributes: [
				{ type: 'SpreadAttribute', expression: {} },
				{ type: 'Attribute', name: 'content', value: 'test' }
			]
		} as any;
		const result = find_attribute(node, 'content');
		assert.equal(result?.name, 'content');
	});

	test('returns undefined for empty attributes array', () => {
		const node = { attributes: [] } as any;
		assert.equal(find_attribute(node, 'content'), undefined);
	});

	test('skips directive nodes', () => {
		const node = {
			attributes: [
				{ type: 'BindDirective', name: 'value' },
				{ type: 'Attribute', name: 'content', value: 'test' }
			]
		} as any;
		const result = find_attribute(node, 'content');
		assert.equal(result?.name, 'content');
	});
});

describe('generate_import_lines', () => {
	test('generates single default import', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['DocsLink', { path: '@fuzdev/fuz_ui/DocsLink.svelte', kind: 'default' }]
		]);
		assert.equal(
			generate_import_lines(imports),
			"\timport DocsLink from '@fuzdev/fuz_ui/DocsLink.svelte';"
		);
	});

	test('generates single named import', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['resolve', { path: '$app/paths', kind: 'named' }]
		]);
		assert.equal(generate_import_lines(imports), "\timport {resolve} from '$app/paths';");
	});

	test('groups multiple named imports from same path', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['resolve', { path: '$app/paths', kind: 'named' }],
			['base', { path: '$app/paths', kind: 'named' }]
		]);
		assert.equal(generate_import_lines(imports), "\timport {resolve, base} from '$app/paths';");
	});

	test('handles mixed default and named imports', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['DocsLink', { path: '@fuzdev/fuz_ui/DocsLink.svelte', kind: 'default' }],
			['resolve', { path: '$app/paths', kind: 'named' }]
		]);
		assert.equal(
			generate_import_lines(imports),
			"\timport DocsLink from '@fuzdev/fuz_ui/DocsLink.svelte';\n\timport {resolve} from '$app/paths';"
		);
	});

	test('returns empty string for empty map', () => {
		assert.equal(generate_import_lines(new Map()), '');
	});

	test('generates multiple default imports on separate lines', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['DocsLink', { path: '@fuzdev/fuz_ui/DocsLink.svelte', kind: 'default' }],
			['Code', { path: '@fuzdev/fuz_code/Code.svelte', kind: 'default' }]
		]);
		assert.equal(
			generate_import_lines(imports),
			"\timport DocsLink from '@fuzdev/fuz_ui/DocsLink.svelte';\n\timport Code from '@fuzdev/fuz_code/Code.svelte';"
		);
	});

	test('generates separate lines for named imports from different paths', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['resolve', { path: '$app/paths', kind: 'named' }],
			['getContext', { path: 'svelte', kind: 'named' }]
		]);
		assert.equal(
			generate_import_lines(imports),
			"\timport {resolve} from '$app/paths';\n\timport {getContext} from 'svelte';"
		);
	});

	test('uses custom indent for default import', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['DocsLink', { path: '@fuzdev/fuz_ui/DocsLink.svelte', kind: 'default' }]
		]);
		assert.equal(
			generate_import_lines(imports, '  '),
			"  import DocsLink from '@fuzdev/fuz_ui/DocsLink.svelte';"
		);
	});

	test('uses custom indent for named imports', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['resolve', { path: '$app/paths', kind: 'named' }],
			['base', { path: '$app/paths', kind: 'named' }]
		]);
		assert.equal(
			generate_import_lines(imports, '    '),
			"    import {resolve, base} from '$app/paths';"
		);
	});

	test('uses empty indent', () => {
		const imports: Map<string, PreprocessImportInfo> = new Map([
			['resolve', { path: '$app/paths', kind: 'named' }]
		]);
		assert.equal(generate_import_lines(imports, ''), "import {resolve} from '$app/paths';");
	});
});

describe('resolve_component_names', () => {
	test('resolves default import', () => {
		const ast = parse(`<script lang="ts">import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>`, {
			modern: true
		});
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.equal(names.size, 1);
	});

	test('resolves renamed default import', () => {
		const ast = parse(
			`<script lang="ts">import Markdown from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Markdown'));
		assert.equal(names.size, 1);
	});

	test('returns empty map for unrelated import', () => {
		const ast = parse(`<script lang="ts">import Foo from './Foo.svelte';</script>`, {
			modern: true
		});
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.equal(names.size, 0);
	});

	test('returns empty map when no script', () => {
		const ast = parse(`<p>No script</p>`, { modern: true });
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.equal(names.size, 0);
	});

	test('resolves from multiple import sources', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	import Markdown from '#lib/Mdz.svelte';
</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte', '#lib/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.ok(names.has('Markdown'));
		assert.equal(names.size, 2);
	});

	test('ignores namespace imports', () => {
		const ast = parse(
			`<script lang="ts">import * as Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.equal(names.size, 0);
	});

	test('ignores non-matching imports from same file', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	import Foo from './Foo.svelte';
</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.ok(!names.has('Foo'));
		assert.equal(names.size, 1);
	});

	test('returns import node references', () => {
		const ast = parse(`<script lang="ts">import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>`, {
			modern: true
		});
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		const info = names.get('Mdz');
		assert.ok(info);
		assert.equal(info.import_node.type, 'ImportDeclaration');
		assert.equal(info.specifier.local.name, 'Mdz');
	});

	test('resolves named import', () => {
		const ast = parse(`<script lang="ts">import {Mdz} from '@fuzdev/fuz_ui/Mdz.svelte';</script>`, {
			modern: true
		});
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.equal(names.size, 1);
	});

	test('resolves aliased named import', () => {
		const ast = parse(
			`<script lang="ts">import {default as Markdown} from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Markdown'));
		assert.equal(names.size, 1);
	});

	test('resolves import from module script', () => {
		const ast = parse(`<script module>import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>`, {
			modern: true
		});
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.equal(names.size, 1);
	});

	test('resolves multiple specifiers from same import', () => {
		const ast = parse(
			`<script lang="ts">import Mdz, {helper} from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.ok(names.has('helper'));
		assert.equal(names.size, 2);
		// Both specifiers share the same import_node
		assert.equal(names.get('Mdz')!.import_node, names.get('helper')!.import_node);
	});

	const template_shadows: Array<[label: string, template: string]> = [
		['a snippet parameter', '{#snippet s(Mdz)}<Mdz content="x" />{/snippet}'],
		['an each item', '{#each items as Mdz}<Mdz content="x" />{/each}'],
		['a destructured each item', '{#each items as { Mdz }}<Mdz content="x" />{/each}'],
		['an await value', '{#await p then Mdz}<Mdz content="x" />{/await}'],
		['a const tag', '{#if ok}{@const Mdz = other}<Mdz content="x" />{/if}'],
		['a let directive', '<Foo let:Mdz><Mdz content="x" /></Foo>']
	];
	test.each(template_shadows)(
		'leaves out an import the template declares again: %s',
		(_label, template) => {
			const ast = parse(
				`<script>
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	import Other from '@fuzdev/fuz_ui/Mdz.svelte';
</script>
<Mdz content="y" />
${template}`,
				{ modern: true }
			);
			const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
			assert.deepEqual([...names.keys()], ['Other']);
		}
	);

	test('returns empty map for side-effect-only import with no specifiers', () => {
		const ast = parse(`<script lang="ts">import '@fuzdev/fuz_ui/Mdz.svelte';</script>`, {
			modern: true
		});
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.equal(names.size, 0);
	});

	test('resolves imports from both instance and module scripts', () => {
		const ast = parse(
			`<script module>import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>
<script lang="ts">import Code from '@fuzdev/fuz_code/Code.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, [
			'@fuzdev/fuz_ui/Mdz.svelte',
			'@fuzdev/fuz_code/Code.svelte'
		]);
		assert.ok(names.has('Mdz'));
		assert.ok(names.has('Code'));
		assert.equal(names.size, 2);
	});

	const instance_shadows: Array<[label: string, instance: string]> = [
		['a function', 'function Mdz() {}'],
		['an exported function', 'export function Mdz() {}'],
		['a class', 'class Mdz {}'],
		['a `var` in a block', '{ var Mdz = other; }'],
		['a `var` in a loop', 'for (var Mdz of others) {}'],
		['a destructured `var` in a block', 'if (ok) { var {Mdz} = other; }']
	];
	test.each(instance_shadows)(
		'leaves out a module import the instance script declares again: %s',
		(_label, instance) => {
			const source = `<script module>
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	import Other from '@fuzdev/fuz_ui/Mdz.svelte';
</script>
<script>${instance}</script>
<Mdz content="x" />`;
			compile(source, { generate: false }); // Svelte allows it
			const names = resolve_component_names(parse(source, { modern: true }), [
				'@fuzdev/fuz_ui/Mdz.svelte'
			]);
			assert.deepEqual([...names.keys()], ['Other']);
		}
	);

	// Svelte refuses a name that both scripts import, but only after the preprocessors have run
	test('leaves out a module import the instance script imports from elsewhere', () => {
		const ast = parse(
			`<script module>import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>
<script>import Mdz from './Other.svelte';</script>`,
			{ modern: true }
		);
		assert.equal(resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']).size, 0);
	});

	test("resolves a name both scripts import to the instance script's import", () => {
		const ast = parse(
			`<script module>import {Mdz} from '@fuzdev/fuz_ui/Mdz.svelte';</script>
<script>import Mdz from '#lib/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte', '#lib/Mdz.svelte']);
		assert.equal(names.size, 1);
		assert.equal(names.get('Mdz')!.import_node, ast.instance!.content.body[0]);
	});

	test("lists the instance script's imports first", () => {
		const ast = parse(
			`<script module>import A from './M.svelte'; import B from './M.svelte';</script>
<script>import C from './M.svelte'; import D from './M.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['./M.svelte']);
		assert.deepEqual([...names.keys()], ['C', 'D', 'A', 'B']);
	});

	test.each(type_uses('Mdz'))(
		'keeps an import that a declaration has only in its type: %s',
		(_label, instance, template) => {
			const source = `<script module lang="ts">import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>
<script lang="ts">${instance}</script>
<Mdz content="x" />
${template}`;
			compile(source, { generate: false }); // Svelte allows it
			const names = resolve_component_names(parse(source, { modern: true }), [
				'@fuzdev/fuz_ui/Mdz.svelte'
			]);
			assert.deepEqual([...names.keys()], ['Mdz']);
		}
	);

	const type_declarations: Array<[label: string, instance: string]> = [
		['a type import', `import type Mdz from './Other.svelte';`],
		['an interface', 'interface Mdz {}'],
		['a type alias', 'type Mdz = string;']
	];
	test.each(type_declarations)(
		'leaves out a module import whose name the instance script declares as a type: %s',
		(_label, instance) => {
			const ast = parse(
				`<script module lang="ts">import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>
<script lang="ts">${instance}</script>`,
				{ modern: true }
			);
			assert.equal(resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']).size, 0);
		}
	);

	test('skips import type declaration', () => {
		const ast = parse(
			`<script lang="ts">import type Mdz from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.equal(names.size, 0);
	});

	test('skips type specifier in mixed import', () => {
		const ast = parse(
			`<script lang="ts">import Mdz, {type MdzNode} from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.ok(names.has('Mdz'));
		assert.ok(!names.has('MdzNode'));
		assert.equal(names.size, 1);
	});

	test('skips import type with aliased specifier', () => {
		const ast = parse(
			`<script lang="ts">import type {default as Mdz} from '@fuzdev/fuz_ui/Mdz.svelte';</script>`,
			{ modern: true }
		);
		const names = resolve_component_names(ast, ['@fuzdev/fuz_ui/Mdz.svelte']);
		assert.equal(names.size, 0);
	});
});

describe('find_import_insert_position', () => {
	test('returns end of last import declaration', () => {
		const source = `<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	import {resolve} from '$app/paths';
	const x = 1;
</script>`;
		const ast = parse(source, { modern: true });
		const pos = find_import_insert_position(ast.instance!);
		// Position should be immediately after the last import's semicolon
		const last_import_end = source.indexOf("from '$app/paths';") + "from '$app/paths';".length;
		assert.equal(pos, last_import_end);
	});

	test('returns script body start when no imports', () => {
		const source = `<script lang="ts">
	const x = 1;
</script>`;
		const ast = parse(source, { modern: true });
		const pos = find_import_insert_position(ast.instance!);
		assert.equal(pos, (ast.instance!.content as any).start);
	});

	test('returns end of single import declaration', () => {
		const source = `<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	const x = 1;
</script>`;
		const ast = parse(source, { modern: true });
		const pos = find_import_insert_position(ast.instance!);
		const import_end =
			source.indexOf("from '@fuzdev/fuz_ui/Mdz.svelte';") +
			"from '@fuzdev/fuz_ui/Mdz.svelte';".length;
		assert.equal(pos, import_end);
	});

	test('returns end of last import when imports are non-contiguous', () => {
		const source = `<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	const x = 1;
	import {resolve} from '$app/paths';
</script>`;
		const ast = parse(source, { modern: true });
		const pos = find_import_insert_position(ast.instance!);
		// Should return end of the last import, even though there's a statement in between
		const last_import_end = source.indexOf("from '$app/paths';") + "from '$app/paths';".length;
		assert.equal(pos, last_import_end);
	});
});

describe('has_identifier_in_tree', () => {
	test('returns false for null', () => {
		assert.equal(has_identifier_in_tree(null, 'Mdz'), false);
	});

	test('returns false for undefined', () => {
		assert.equal(has_identifier_in_tree(undefined, 'Mdz'), false);
	});

	test('returns false for number', () => {
		assert.equal(has_identifier_in_tree(42, 'Mdz'), false);
	});

	test('returns false for string', () => {
		assert.equal(has_identifier_in_tree('Mdz', 'Mdz'), false);
	});

	test('returns false for boolean', () => {
		assert.equal(has_identifier_in_tree(true, 'Mdz'), false);
	});

	test('returns false for empty object', () => {
		assert.equal(has_identifier_in_tree({ type: 'Program', body: [] }, 'Mdz'), false);
	});

	test('returns true for direct identifier match', () => {
		assert.equal(has_identifier_in_tree({ type: 'Identifier', name: 'Mdz' }, 'Mdz'), true);
	});

	test('returns false for different identifier name', () => {
		assert.equal(has_identifier_in_tree({ type: 'Identifier', name: 'Foo' }, 'Mdz'), false);
	});

	test('returns false for string literal with matching value', () => {
		assert.equal(has_identifier_in_tree({ type: 'Literal', value: 'Mdz' }, 'Mdz'), false);
	});

	test('finds identifier in variable declaration init', () => {
		const node = {
			type: 'VariableDeclaration',
			declarations: [
				{
					type: 'VariableDeclarator',
					id: { type: 'Identifier', name: 'X' },
					init: { type: 'Identifier', name: 'Mdz' }
				}
			]
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('finds identifier in function call argument', () => {
		const node = {
			type: 'CallExpression',
			callee: { type: 'Identifier', name: 'fn' },
			arguments: [{ type: 'Identifier', name: 'Mdz' }]
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('finds identifier in member expression object', () => {
		const node = {
			type: 'MemberExpression',
			object: { type: 'Identifier', name: 'Mdz' },
			property: { type: 'Identifier', name: 'foo' }
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('finds identifier in assignment right side', () => {
		const node = {
			type: 'AssignmentExpression',
			left: { type: 'Identifier', name: 'X' },
			right: { type: 'Identifier', name: 'Mdz' }
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('finds identifier in deeply nested structure', () => {
		const node = {
			type: 'ExpressionStatement',
			expression: {
				type: 'CallExpression',
				callee: { type: 'Identifier', name: 'outer' },
				arguments: [
					{
						type: 'CallExpression',
						callee: { type: 'Identifier', name: 'inner' },
						arguments: [{ type: 'Identifier', name: 'Mdz' }]
					}
				]
			}
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('skips nodes in the skip set', () => {
		const import_node = {
			type: 'ImportDeclaration',
			specifiers: [{ type: 'ImportDefaultSpecifier', local: { type: 'Identifier', name: 'Mdz' } }],
			source: { type: 'Literal', value: '@fuzdev/fuz_ui/Mdz.svelte' }
		};
		assert.equal(has_identifier_in_tree(import_node, 'Mdz', new Set([import_node])), false);
	});

	test('finds identifier in array elements', () => {
		const node = [
			{ type: 'Identifier', name: 'Foo' },
			{ type: 'Identifier', name: 'Mdz' }
		];
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('returns false for empty array', () => {
		assert.equal(has_identifier_in_tree([], 'Mdz'), false);
	});

	// Non-reference positions (should return false)

	test('returns false for non-computed member property (obj.Mdz)', () => {
		const node = {
			type: 'MemberExpression',
			object: { type: 'Identifier', name: 'obj' },
			property: { type: 'Identifier', name: 'Mdz' },
			computed: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for non-computed object key ({ Mdz: 123 })', () => {
		const node = {
			type: 'Property',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'Literal', value: 123 },
			computed: false,
			shorthand: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for non-computed destructuring key ({ Mdz: x } = obj)', () => {
		const node = {
			type: 'Property',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'Identifier', name: 'x' },
			computed: false,
			shorthand: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for non-computed method name (class { Mdz() {} })', () => {
		const node = {
			type: 'MethodDefinition',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'FunctionExpression', body: { type: 'BlockStatement', body: [] } },
			computed: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for labeled statement (Mdz: for(;;){})', () => {
		const node = {
			type: 'LabeledStatement',
			label: { type: 'Identifier', name: 'Mdz' },
			body: { type: 'ForStatement', body: { type: 'BlockStatement', body: [] } }
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for break statement label (break Mdz)', () => {
		const node = {
			type: 'BreakStatement',
			label: { type: 'Identifier', name: 'Mdz' }
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for continue statement label (continue Mdz)', () => {
		const node = {
			type: 'ContinueStatement',
			label: { type: 'Identifier', name: 'Mdz' }
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns false for non-computed class field (class { Mdz = 1 })', () => {
		const node = {
			type: 'PropertyDefinition',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'Literal', value: 1 },
			computed: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), false);
	});

	test('returns true for computed class field (class { [Mdz] = 1 })', () => {
		const node = {
			type: 'PropertyDefinition',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'Literal', value: 1 },
			computed: true
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	// Reference positions (should return true)

	test('returns true for computed member property (obj[Mdz])', () => {
		const node = {
			type: 'MemberExpression',
			object: { type: 'Identifier', name: 'obj' },
			property: { type: 'Identifier', name: 'Mdz' },
			computed: true
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('returns true for computed object key ({ [Mdz]: 123 })', () => {
		const node = {
			type: 'Property',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'Literal', value: 123 },
			computed: true,
			shorthand: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('returns true for shorthand property ({ Mdz })', () => {
		const node = {
			type: 'Property',
			key: { type: 'Identifier', name: 'Mdz' },
			value: { type: 'Identifier', name: 'Mdz' },
			computed: false,
			shorthand: true
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});

	test('returns true for member expression object (Mdz.foo)', () => {
		const node = {
			type: 'MemberExpression',
			object: { type: 'Identifier', name: 'Mdz' },
			property: { type: 'Identifier', name: 'foo' },
			computed: false
		};
		assert.equal(has_identifier_in_tree(node, 'Mdz'), true);
	});
});

describe('escape_svelte_text', () => {
	test('returns empty string unchanged', () => {
		assert.equal(escape_svelte_text(''), '');
	});

	test('returns plain text unchanged', () => {
		assert.equal(escape_svelte_text('hello world'), 'hello world');
	});

	test('escapes opening brace', () => {
		assert.equal(escape_svelte_text('{value}'), "{'{'}value{'}'}");
	});

	test('escapes closing brace', () => {
		assert.equal(escape_svelte_text('}'), "{'}'}");
	});

	test('escapes less-than to &lt;', () => {
		assert.equal(escape_svelte_text('<div>'), '&lt;div>');
	});

	test('escapes ampersand to &amp;', () => {
		assert.equal(escape_svelte_text('a & b'), 'a &amp; b');
	});

	test('does not escape greater-than', () => {
		assert.equal(escape_svelte_text('a > b'), 'a > b');
	});

	test('escapes all special characters in mixed content', () => {
		assert.equal(escape_svelte_text('<div>{a & b}</div>'), "&lt;div>{'{'}a &amp; b{'}'}&lt;/div>");
	});

	test('escapes multiple braces', () => {
		assert.equal(escape_svelte_text('{{}}'), "{'{'}{'{'}{'}'}{'}'}");
	});

	test('escapes ampersand in HTML entities', () => {
		assert.equal(escape_svelte_text('&amp;'), '&amp;amp;');
	});

	test('handles text with only special characters', () => {
		assert.equal(escape_svelte_text('{<&'), "{'{'}&lt;&amp;");
	});

	test('preserves whitespace and newlines', () => {
		assert.equal(escape_svelte_text('line 1\nline 2\ttab'), 'line 1\nline 2\ttab');
	});

	test('escapes Svelte block syntax in text', () => {
		assert.equal(escape_svelte_text('{#if condition}'), "{'{'}#if condition{'}'}");
	});

	test('escapes Svelte expression tag syntax in text', () => {
		assert.equal(escape_svelte_text('{@html content}'), "{'{'}@html content{'}'}");
	});
});

describe('has_identifier_in_tree with parsed Svelte ASTs', () => {
	test('finds identifier in template ExpressionTag', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
</script>

{Mdz}`,
			{ modern: true }
		);
		assert.equal(has_identifier_in_tree(ast.fragment, 'Mdz'), true);
	});

	test('finds identifier in template attribute expression', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	import Foo from './Foo.svelte';
</script>

<Foo comp={Mdz} />`,
			{ modern: true }
		);
		assert.equal(has_identifier_in_tree(ast.fragment, 'Mdz'), true);
	});

	test('finds identifier in if block test', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
</script>

{#if Mdz}yes{/if}`,
			{ modern: true }
		);
		assert.equal(has_identifier_in_tree(ast.fragment, 'Mdz'), true);
	});

	test('does not match Component.name (plain string, not Identifier)', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
</script>

<Mdz content="text" />`,
			{ modern: true }
		);
		assert.equal(has_identifier_in_tree(ast.fragment, 'Mdz'), false);
	});

	test('finds identifier in script body (outside import)', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	const X = Mdz;
</script>`,
			{ modern: true }
		);
		const import_node = ast.instance!.content.body[0];
		assert.equal(
			has_identifier_in_tree(ast.instance!.content, 'Mdz', new Set([import_node])),
			true
		);
	});

	test('returns false for script body with only the import', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
</script>`,
			{ modern: true }
		);
		const import_node = ast.instance!.content.body[0];
		assert.equal(
			has_identifier_in_tree(ast.instance!.content, 'Mdz', new Set([import_node])),
			false
		);
	});

	test('returns false for obj.Mdz in script (non-reference member property)', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	const x = obj.Mdz;
</script>`,
			{ modern: true }
		);
		const import_node = ast.instance!.content.body[0];
		assert.equal(
			has_identifier_in_tree(ast.instance!.content, 'Mdz', new Set([import_node])),
			false
		);
	});

	test('returns true for obj[Mdz] in script (computed member property)', () => {
		const ast = parse(
			`<script lang="ts">
	import Mdz from '@fuzdev/fuz_ui/Mdz.svelte';
	const x = obj[Mdz];
</script>`,
			{ modern: true }
		);
		const import_node = ast.instance!.content.body[0];
		assert.equal(
			has_identifier_in_tree(ast.instance!.content, 'Mdz', new Set([import_node])),
			true
		);
	});

	const directives: Array<[label: string, attribute: string, expected: boolean]> = [
		['style shorthand', 'style:name', true],
		['style shorthand with a modifier', 'style:name|important', true],
		['style with an expression', 'style:name={other}', false],
		['style with text', 'style:name="red"', false],
		['class shorthand', 'class:name', true],
		['class with an expression', 'class:name={other}', false],
		['bind shorthand', 'bind:name', true],
		['use', 'use:name', true],
		['use with an argument', 'use:name={other}', true],
		['use of a member', 'use:name.action', true],
		['use of a property', 'use:actions.name', false],
		['transition', 'transition:name', true],
		['in', 'in:name', true],
		['out', 'out:name', true],
		['animate', 'animate:name', true],
		['event', 'on:name={other}', false]
	];
	test.each(directives)('directive: %s', (_label, attribute, expected) => {
		const ast = parse(`<p ${attribute}></p>`, { modern: true });
		assert.strictEqual(has_identifier_in_tree(ast.fragment, 'name'), expected);
	});

	const type_members: Array<[label: string, member: string, expected: boolean]> = [
		['property', 'name: string', false],
		['optional property', 'name?: string', false],
		['computed property', '[name]: string', true],
		['property type', 'other: typeof name', true],
		['method', 'name(): string', false],
		['computed method', '[name](): string', true],
		['getter', 'get name(): string', false]
	];
	test.each(type_members)('type member: %s', (_label, member, expected) => {
		const ast = parse(`<script lang="ts">type A = {${member}};</script>`, { modern: true });
		assert.strictEqual(has_identifier_in_tree(ast.instance!.content, 'name'), expected);
	});

	test('skips a directive in the skip set', () => {
		const ast = parse('<p style:name></p>', { modern: true });
		assert.isFalse(has_identifier_in_tree(ast.fragment, 'name', new Set(ast.fragment.nodes)));
	});
});

describe('try_extract_conditional_chain', () => {
	test('returns null for boolean true value', () => {
		assert.equal(try_extract_conditional_chain(true, '', new Map()), null);
	});

	test('returns null for array value', () => {
		assert.equal(
			try_extract_conditional_chain([{ type: 'Text', data: 'hello' }] as any, '', new Map()),
			null
		);
	});

	test('returns null for non-conditional expression', () => {
		assert.equal(
			try_extract_conditional_chain(
				{ type: 'ExpressionTag', expression: { type: 'Literal', value: 'hello' } } as any,
				'hello',
				new Map()
			),
			null
		);
	});

	test('extracts 2-branch chain (equivalent to simple ternary)', () => {
		const source = "show ? 'yes' : 'no'";
		const result = try_extract_conditional_chain(
			{
				type: 'ExpressionTag',
				expression: {
					type: 'ConditionalExpression',
					test: { type: 'Identifier', name: 'show', start: 0, end: 4 },
					consequent: { type: 'Literal', value: 'yes' },
					alternate: { type: 'Literal', value: 'no' }
				}
			} as any,
			source,
			new Map()
		);
		assert.ok(result !== null);
		assert.equal(result.length, 2);
		assert.equal(result[0]!.test_source, 'show');
		assert.equal(result[0]!.value, 'yes');
		assert.equal(result[1]!.test_source, null);
		assert.equal(result[1]!.value, 'no');
	});

	test('extracts 3-branch chain (nested ternary)', () => {
		const source = "a ? 'x' : b ? 'y' : 'z'";
		const result = try_extract_conditional_chain(
			{
				type: 'ExpressionTag',
				expression: {
					type: 'ConditionalExpression',
					test: { type: 'Identifier', name: 'a', start: 0, end: 1 },
					consequent: { type: 'Literal', value: 'x' },
					alternate: {
						type: 'ConditionalExpression',
						test: { type: 'Identifier', name: 'b', start: 10, end: 11 },
						consequent: { type: 'Literal', value: 'y' },
						alternate: { type: 'Literal', value: 'z' }
					}
				}
			} as any,
			source,
			new Map()
		);
		assert.ok(result !== null);
		assert.equal(result.length, 3);
		assert.equal(result[0]!.test_source, 'a');
		assert.equal(result[0]!.value, 'x');
		assert.equal(result[1]!.test_source, 'b');
		assert.equal(result[1]!.value, 'y');
		assert.equal(result[2]!.test_source, null);
		assert.equal(result[2]!.value, 'z');
	});

	test('extracts 4-branch chain', () => {
		const source = "a ? 'w' : b ? 'x' : c ? 'y' : 'z'";
		const result = try_extract_conditional_chain(
			{
				type: 'ExpressionTag',
				expression: {
					type: 'ConditionalExpression',
					test: { type: 'Identifier', name: 'a', start: 0, end: 1 },
					consequent: { type: 'Literal', value: 'w' },
					alternate: {
						type: 'ConditionalExpression',
						test: { type: 'Identifier', name: 'b', start: 10, end: 11 },
						consequent: { type: 'Literal', value: 'x' },
						alternate: {
							type: 'ConditionalExpression',
							test: { type: 'Identifier', name: 'c', start: 20, end: 21 },
							consequent: { type: 'Literal', value: 'y' },
							alternate: { type: 'Literal', value: 'z' }
						}
					}
				}
			} as any,
			source,
			new Map()
		);
		assert.ok(result !== null);
		assert.equal(result.length, 4);
		assert.equal(result[0]!.test_source, 'a');
		assert.equal(result[0]!.value, 'w');
		assert.equal(result[1]!.test_source, 'b');
		assert.equal(result[1]!.value, 'x');
		assert.equal(result[2]!.test_source, 'c');
		assert.equal(result[2]!.value, 'y');
		assert.equal(result[3]!.test_source, null);
		assert.equal(result[3]!.value, 'z');
	});

	test('returns null when one branch is dynamic', () => {
		const source = "a ? 'x' : b ? dynamic : 'z'";
		assert.equal(
			try_extract_conditional_chain(
				{
					type: 'ExpressionTag',
					expression: {
						type: 'ConditionalExpression',
						test: { type: 'Identifier', name: 'a', start: 0, end: 1 },
						consequent: { type: 'Literal', value: 'x' },
						alternate: {
							type: 'ConditionalExpression',
							test: { type: 'Identifier', name: 'b', start: 10, end: 11 },
							consequent: { type: 'Identifier', name: 'dynamic' },
							alternate: { type: 'Literal', value: 'z' }
						}
					}
				} as any,
				source,
				new Map()
			),
			null
		);
	});

	test('returns null when first consequent is dynamic', () => {
		const source = "a ? dynamic : 'z'";
		assert.equal(
			try_extract_conditional_chain(
				{
					type: 'ExpressionTag',
					expression: {
						type: 'ConditionalExpression',
						test: { type: 'Identifier', name: 'a', start: 0, end: 1 },
						consequent: { type: 'Identifier', name: 'dynamic' },
						alternate: { type: 'Literal', value: 'z' }
					}
				} as any,
				source,
				new Map()
			),
			null
		);
	});

	test('returns null when final else is dynamic', () => {
		const source = "a ? 'x' : b ? 'y' : dynamic";
		assert.equal(
			try_extract_conditional_chain(
				{
					type: 'ExpressionTag',
					expression: {
						type: 'ConditionalExpression',
						test: { type: 'Identifier', name: 'a', start: 0, end: 1 },
						consequent: { type: 'Literal', value: 'x' },
						alternate: {
							type: 'ConditionalExpression',
							test: { type: 'Identifier', name: 'b', start: 10, end: 11 },
							consequent: { type: 'Literal', value: 'y' },
							alternate: { type: 'Identifier', name: 'dynamic' }
						}
					}
				} as any,
				source,
				new Map()
			),
			null
		);
	});

	test('resolves branches through bindings', () => {
		const source = 'a ? A : b ? B : C';
		const bindings = new Map([
			['A', 'alpha'],
			['B', 'beta'],
			['C', 'gamma']
		]);
		const result = try_extract_conditional_chain(
			{
				type: 'ExpressionTag',
				expression: {
					type: 'ConditionalExpression',
					test: { type: 'Identifier', name: 'a', start: 0, end: 1 },
					consequent: { type: 'Identifier', name: 'A' },
					alternate: {
						type: 'ConditionalExpression',
						test: { type: 'Identifier', name: 'b', start: 8, end: 9 },
						consequent: { type: 'Identifier', name: 'B' },
						alternate: { type: 'Identifier', name: 'C' }
					}
				}
			} as any,
			source,
			bindings
		);
		assert.ok(result !== null);
		assert.equal(result.length, 3);
		assert.equal(result[0]!.value, 'alpha');
		assert.equal(result[1]!.value, 'beta');
		assert.equal(result[2]!.value, 'gamma');
	});

	test('handles empty string branch', () => {
		const source = "show ? 'content' : ''";
		const result = try_extract_conditional_chain(
			{
				type: 'ExpressionTag',
				expression: {
					type: 'ConditionalExpression',
					test: { type: 'Identifier', name: 'show', start: 0, end: 4 },
					consequent: { type: 'Literal', value: 'content' },
					alternate: { type: 'Literal', value: '' }
				}
			} as any,
			source,
			new Map()
		);
		assert.ok(result !== null);
		assert.equal(result.length, 2);
		assert.equal(result[0]!.value, 'content');
		assert.equal(result[1]!.value, '');
	});

	test('extracts exactly 10 branches (MAX_BRANCHES limit)', () => {
		// Build a 10-branch chain: a0 ? 'v0' : a1 ? 'v1' : ... : a8 ? 'v8' : 'v9'
		// 9 conditions + 1 final else = 10 branches
		const build_chain = (depth: number): any => {
			if (depth === 0) {
				return { type: 'Literal', value: 'v9' };
			}
			const i = 9 - depth;
			return {
				type: 'ConditionalExpression',
				test: { type: 'Identifier', name: `a${i}`, start: i * 10, end: i * 10 + 2 },
				consequent: { type: 'Literal', value: `v${i}` },
				alternate: build_chain(depth - 1)
			};
		};
		const source =
			'a0 ? v0 : a1 ? v1 : a2 ? v2 : a3 ? v3 : a4 ? v4 : a5 ? v5 : a6 ? v6 : a7 ? v7 : a8 ? v8 : v9';
		const result = try_extract_conditional_chain(
			{ type: 'ExpressionTag', expression: build_chain(9) } as any,
			source,
			new Map()
		);
		assert.ok(result !== null, 'should handle exactly 10 branches');
		assert.equal(result.length, 10);
		for (let i = 0; i < 10; i++) {
			assert.equal(result[i]!.value, `v${i}`);
		}
		assert.equal(result[9]!.test_source, null, 'last branch should be else');
	});

	test('returns null for 11 branches (exceeds MAX_BRANCHES)', () => {
		// Build an 11-branch chain: 10 conditions + 1 final else
		const build_chain = (depth: number): any => {
			if (depth === 0) {
				return { type: 'Literal', value: 'v10' };
			}
			const i = 10 - depth;
			return {
				type: 'ConditionalExpression',
				test: { type: 'Identifier', name: `a${i}`, start: i * 10, end: i * 10 + 2 },
				consequent: { type: 'Literal', value: `v${i}` },
				alternate: build_chain(depth - 1)
			};
		};
		const source =
			'a0 ? v0 : a1 ? v1 : a2 ? v2 : a3 ? v3 : a4 ? v4 : a5 ? v5 : a6 ? v6 : a7 ? v7 : a8 ? v8 : a9 ? v9 : v10';
		const result = try_extract_conditional_chain(
			{ type: 'ExpressionTag', expression: build_chain(10) } as any,
			source,
			new Map()
		);
		assert.equal(result, null, 'should return null when exceeding MAX_BRANCHES');
	});
});

describe('remove_import_declaration', () => {
	test('removes import and consumes surrounding whitespace', () => {
		const source = "line_before\n\timport Foo from 'foo';\nline_after";
		// "import Foo from 'foo';" starts at 13, ends at 35 (semicolon is at 34)
		const node = { start: 13, end: 35 } as ImportDeclaration & { start: number; end: number };
		const removed: Array<[number, number]> = [];
		const s = { remove: (a: number, b: number) => removed.push([a, b]) };
		remove_import_declaration(s, node, source);
		// Should consume leading tab (pos 12) and trailing newline (pos 35)
		assert.equal(removed.length, 1);
		assert.equal(removed[0]![0], 12);
		assert.equal(removed[0]![1], 36);
	});
});

describe('remove_import_specifier', () => {
	test('removes default specifier from mixed import', () => {
		const source = "\timport Mdz, {other} from '@fuzdev/fuz_ui/Mdz.svelte';";
		const default_spec = { type: 'ImportDefaultSpecifier', local: { name: 'Mdz' } } as any;
		const named_spec = {
			type: 'ImportSpecifier',
			local: { name: 'other' },
			imported: { type: 'Identifier', name: 'other' }
		} as any;
		const node = {
			start: 1,
			end: 54,
			specifiers: [default_spec, named_spec],
			source: { value: '@fuzdev/fuz_ui/Mdz.svelte' }
		} as ImportDeclaration & { start: number; end: number };

		let overwritten = '';
		const s = { overwrite: (_a: number, _b: number, content: string) => (overwritten = content) };
		remove_import_specifier(s, node, default_spec, source);
		assert.equal(overwritten, "\timport {other} from '@fuzdev/fuz_ui/Mdz.svelte';");
	});

	test('removes named specifier keeping default', () => {
		const source = "\timport Default, {Mdz} from 'source';";
		const default_spec = { type: 'ImportDefaultSpecifier', local: { name: 'Default' } } as any;
		const named_spec = {
			type: 'ImportSpecifier',
			local: { name: 'Mdz' },
			imported: { type: 'Identifier', name: 'Mdz' }
		} as any;
		const node = {
			start: 1,
			end: 37,
			specifiers: [default_spec, named_spec],
			source: { value: 'source' }
		} as ImportDeclaration & { start: number; end: number };

		let overwritten = '';
		const s = { overwrite: (_a: number, _b: number, content: string) => (overwritten = content) };
		remove_import_specifier(s, node, named_spec, source);
		assert.equal(overwritten, "\timport Default from 'source';");
	});

	test('removes aliased named specifier', () => {
		const source = "\timport {default as Mdz, MdzNode} from 'source';";
		const alias_spec = {
			type: 'ImportSpecifier',
			local: { name: 'Mdz' },
			imported: { type: 'Identifier', name: 'default' }
		} as any;
		const other_spec = {
			type: 'ImportSpecifier',
			local: { name: 'MdzNode' },
			imported: { type: 'Identifier', name: 'MdzNode' }
		} as any;
		const node = {
			start: 1,
			end: 48,
			specifiers: [alias_spec, other_spec],
			source: { value: 'source' }
		} as ImportDeclaration & { start: number; end: number };

		let overwritten = '';
		const s = { overwrite: (_a: number, _b: number, content: string) => (overwritten = content) };
		remove_import_specifier(s, node, alias_spec, source);
		assert.equal(overwritten, "\timport {MdzNode} from 'source';");
	});

	test('preserves renamed specifiers', () => {
		const source = "\timport {Mdz, foo as bar} from 'source';";
		const mdz_spec = {
			type: 'ImportSpecifier',
			local: { name: 'Mdz' },
			imported: { type: 'Identifier', name: 'Mdz' }
		} as any;
		const renamed_spec = {
			type: 'ImportSpecifier',
			local: { name: 'bar' },
			imported: { type: 'Identifier', name: 'foo' }
		} as any;
		const node = {
			start: 1,
			end: 40,
			specifiers: [mdz_spec, renamed_spec],
			source: { value: 'source' }
		} as ImportDeclaration & { start: number; end: number };

		let overwritten = '';
		const s = { overwrite: (_a: number, _b: number, content: string) => (overwritten = content) };
		remove_import_specifier(s, node, mdz_spec, source);
		assert.equal(overwritten, "\timport {foo as bar} from 'source';");
	});

	test('appends additional_lines to overwrite', () => {
		const source = "\timport Mdz, {other} from 'source';";
		const default_spec = { type: 'ImportDefaultSpecifier', local: { name: 'Mdz' } } as any;
		const named_spec = {
			type: 'ImportSpecifier',
			local: { name: 'other' },
			imported: { type: 'Identifier', name: 'other' }
		} as any;
		const node = {
			start: 1,
			end: 35,
			specifiers: [default_spec, named_spec],
			source: { value: 'source' }
		} as ImportDeclaration & { start: number; end: number };

		let overwritten = '';
		const s = { overwrite: (_a: number, _b: number, content: string) => (overwritten = content) };
		remove_import_specifier(s, node, default_spec, source, "\n\timport New from 'new';");
		assert.equal(overwritten, "\timport {other} from 'source';\n\timport New from 'new';");
	});

	const statements: Array<[label: string, source: string, expected: string]> = [
		[
			'a default beside a namespace, keeping the namespace',
			`import Mdz, * as ns from 'source';`,
			`import * as ns from 'source';`
		],
		[
			'type specifiers',
			`import {type Foo, Mdz} from 'source';`,
			`import {type Foo} from 'source';`
		],
		[
			'an aliased type specifier beside a default',
			`import Default, {Mdz, type Foo as Bar} from 'source';`,
			`import Default, {type Foo as Bar} from 'source';`
		],
		['a type import', `import type {Mdz, Foo} from 'source';`, `import type {Foo} from 'source';`],
		[
			'import attributes',
			`import Mdz, {other} from 'source' with {type: 'json', 'a-b': "it's"};`,
			`import {other} from 'source' with {type: 'json', 'a-b': "it's"};`
		],
		[
			'a string export name',
			`import {Mdz, 'a-b' as other} from 'source';`,
			`import {'a-b' as other} from 'source';`
		],
		['a quote in the path', `import Mdz, {other} from "it's";`, `import {other} from "it's";`]
	];
	test.each(statements)('parsed import: %s', (_label, statement, expected) => {
		const source = `<script lang="ts">\n\t${statement}\n</script>`;
		const node = parse(source, { modern: true }).instance!.content.body[0] as ImportDeclaration & {
			start: number;
			end: number;
		};
		const specifier = node.specifiers.find((s) => s.local.name === 'Mdz')!;
		let result = '';
		const s = {
			overwrite: (start: number, end: number, content: string) =>
				(result = source.slice(0, start) + content + source.slice(end))
		};
		remove_import_specifier(s, node, specifier, source);
		assert.strictEqual(result, `<script lang="ts">\n\t${expected}\n</script>`);
		// the result is still valid
		parse(result, { modern: true });
	});

	test('removes a namespace beside a default', () => {
		const source = `<script>import Mdz, * as ns from 'source';</script>`;
		const node = parse(source, { modern: true }).instance!.content.body[0] as ImportDeclaration & {
			start: number;
			end: number;
		};
		let overwritten = '';
		const s = { overwrite: (_a: number, _b: number, content: string) => (overwritten = content) };
		remove_import_specifier(s, node, node.specifiers[1]!, source);
		assert.strictEqual(overwritten, `import Mdz from 'source';`);
	});
});

describe('handle_preprocess_error', () => {
	test('throws with formatted message in throw mode', () => {
		let threw = false;
		try {
			handle_preprocess_error(new Error('parse failed'), '[test]', 'File.svelte', 'throw');
		} catch (error) {
			threw = true;
			assert.ok(error instanceof Error);
			assert.ok(error.message.includes('[test]'));
			assert.ok(error.message.includes('File.svelte'));
			assert.ok(error.message.includes('parse failed'));
			assert.ok(error.cause instanceof Error);
			assert.equal(error.cause.message, 'parse failed');
		}
		assert.ok(threw, 'should throw');
	});

	test('logs to console.error in log mode', () => {
		const logged: Array<string> = [];
		const original = console.error; // eslint-disable-line no-console
		console.error = (...args: Array<any>) => logged.push(args[0]); // eslint-disable-line no-console
		try {
			handle_preprocess_error(new Error('parse failed'), '[test]', 'File.svelte', 'log');
		} finally {
			console.error = original; // eslint-disable-line no-console
		}
		assert.equal(logged.length, 1);
		assert.ok(logged[0]!.includes('[test]'));
		assert.ok(logged[0]!.includes('parse failed'));
	});

	test('handles non-Error objects', () => {
		let threw = false;
		try {
			handle_preprocess_error('string error', '[test]', 'File.svelte', 'throw');
		} catch (error) {
			threw = true;
			assert.ok(error instanceof Error);
			assert.ok(error.message.includes('string error'));
		}
		assert.ok(threw);
	});

	test('handles undefined filename', () => {
		let threw = false;
		try {
			handle_preprocess_error(new Error('fail'), '[test]', undefined, 'throw');
		} catch (error) {
			threw = true;
			assert.ok(error instanceof Error);
			assert.ok(!error.message.includes('undefined'));
			assert.ok(error.message.includes('Preprocessing failed:'));
		}
		assert.ok(threw);
	});
});
