/**
 * Helpers for Svelte preprocessors: reading static strings out of a parsed component, resolving
 * its imports, and editing its script.
 *
 * They take the modern AST (`parse(source, {modern: true})`). The edits use its positions, so give
 * them the source it was parsed from.
 *
 * The AST types come from `svelte` and `@types/estree`, which are optional peer dependencies.
 * Nothing is imported from either at runtime.
 *
 * @module
 */

import type {
	ConditionalExpression,
	Expression,
	ImportDeclaration,
	ImportDefaultSpecifier,
	ImportSpecifier,
	VariableDeclaration
} from 'estree';
import type { AST } from 'svelte/compiler';

import { to_error_message } from './error.ts';

export interface PreprocessImportInfo {
	path: string;
	kind: 'default' | 'named';
}

export interface ResolvedComponentImport {
	import_node: ImportDeclaration;
	specifier: ImportSpecifier | ImportDefaultSpecifier;
}

/**
 * The first plain attribute named `name`. Spreads and directives aren't searched, so a
 * `{...props}` or a `bind:` can still set a prop this doesn't find.
 */
export const find_attribute = (node: AST.Component, name: string): AST.Attribute | undefined => {
	for (const attr of node.attributes) {
		if (attr.type === 'Attribute' && attr.name === name) {
			return attr;
		}
	}
	return undefined;
};

/**
 * The static string value of an expression, or `null` when it isn't known.
 *
 * Reads string literals, template literals, `+`, and the names in `bindings`
 * (`build_static_bindings`). Anything else is `null`.
 *
 * Names are looked up without regard to scope. An `{#each}` or snippet variable that shadows one
 * of `bindings` is given that binding's value.
 */
export const evaluate_static_expr = (
	expr: Expression,
	bindings?: ReadonlyMap<string, string>
): string | null => {
	if (expr.type === 'Literal' && typeof expr.value === 'string') return expr.value;
	if (expr.type === 'TemplateLiteral') {
		if (expr.expressions.length === 0) {
			return expr.quasis.map((q) => q.value.cooked ?? q.value.raw).join('');
		}
		// Try resolving interpolations through bindings
		const parts: Array<string> = [];
		for (let i = 0; i < expr.quasis.length; i++) {
			const quasi = expr.quasis[i]!;
			parts.push(quasi.value.cooked ?? quasi.value.raw);
			if (i < expr.expressions.length) {
				const val = evaluate_static_expr(expr.expressions[i]!, bindings);
				if (val === null) return null;
				parts.push(val);
			}
		}
		return parts.join('');
	}
	if (expr.type === 'BinaryExpression' && expr.operator === '+') {
		if (expr.left.type === 'PrivateIdentifier') return null;
		const left = evaluate_static_expr(expr.left, bindings);
		if (left === null) return null;
		const right = evaluate_static_expr(expr.right, bindings);
		if (right === null) return null;
		return left + right;
	}
	if (expr.type === 'Identifier' && bindings?.has(expr.name)) {
		return bindings.get(expr.name)!;
	}
	return null;
};

/**
 * The static string value of an attribute, or `null` when it isn't known.
 *
 * An `{expression}` is read by `evaluate_static_expr`. A quoted value is read when it is text
 * alone, with its entities decoded, and is `null` when it has an expression in it, even a static
 * one. An attribute with no value is `null` too.
 */
export const extract_static_string = (
	value: AST.Attribute['value'],
	bindings?: ReadonlyMap<string, string>
): string | null => {
	// Boolean attribute (e.g., <Mdz inline />)
	if (value === true) return null;

	// Plain attribute: content="text"
	if (Array.isArray(value)) {
		const first = value[0];
		if (value.length === 1 && first?.type === 'Text') {
			return first.data;
		}
		return null;
	}

	// ExpressionTag: content={expr}
	const expr = value.expression;
	// Null literal
	if (expr.type === 'Literal' && expr.value === null) return null;
	return evaluate_static_expr(expr, bindings);
};

/** One branch of a chain of ternaries. */
export interface ConditionalChainBranch {
	/** The source text of the test, or `null` for the final else. */
	test_source: string | null;
	value: string;
}

/**
 * The branches of a ternary whose results are all static strings, in source order with the final
 * else last. `a ? 'x' : b ? 'y' : 'z'` has three.
 *
 * `null` when the value isn't a ternary, when `evaluate_static_expr` can't read one of the
 * results, or past 10 branches. A ternary is followed only in the else position, so one in another
 * result makes the whole value `null`.
 *
 * @param source - the source the AST was parsed from, for `test_source`
 */
export const try_extract_conditional_chain = (
	value: AST.Attribute['value'],
	source: string,
	bindings: ReadonlyMap<string, string>
): Array<ConditionalChainBranch> | null => {
	if (value === true || Array.isArray(value)) return null;
	const expr = value.expression;
	if (expr.type !== 'ConditionalExpression') return null;

	const MAX_BRANCHES = 10;
	const branches: Array<ConditionalChainBranch> = [];
	let current: ConditionalExpression = expr;

	for (;;) {
		const consequent = evaluate_static_expr(current.consequent, bindings);
		if (consequent === null) return null;

		const test = current.test as any;
		const test_source = source.slice(test.start, test.end);
		branches.push({ test_source, value: consequent });

		if (branches.length >= MAX_BRANCHES) return null;

		if (current.alternate.type === 'ConditionalExpression') {
			current = current.alternate;
		} else {
			// Final else branch
			const alternate = evaluate_static_expr(current.alternate, bindings);
			if (alternate === null) return null;
			branches.push({ test_source: null, value: alternate });
			break;
		}
	}

	return branches;
};

// TODO cross-import tracing: resolve `import {x} from './constants.ts'` by reading
// and parsing the imported module, extracting `export const` values. Would need path
// resolution (`#lib` subpath imports, tsconfig paths), a Program-node variant of this function, and
// cache invalidation when the imported file changes. Start with relative .ts/.js only.

/**
 * The top-level `const`s of both scripts whose values are static strings, by name.
 *
 * A value can use the names declared above it in the same script. When both scripts declare a
 * name, the module script's value wins, though the template sees the instance's.
 */
export const build_static_bindings = (ast: AST.Root): Map<string, string> => {
	const bindings: Map<string, string> = new Map();
	for (const script of [ast.instance, ast.module]) {
		if (!script) continue;
		for (const node of script.content.body) {
			if (node.type !== 'VariableDeclaration' || node.kind !== 'const') continue;
			for (const declarator of node.declarations) {
				if (declarator.id.type !== 'Identifier') continue;
				if (!declarator.init) continue;
				const value = evaluate_static_expr(declarator.init, bindings);
				if (value !== null) {
					bindings.set(declarator.id.name, value);
				}
			}
		}
	}
	return bindings;
};

/**
 * The local names imported from `component_imports` in either script, with the nodes needed to
 * remove each import. An aliased import is under its alias. Namespace and type-only imports are
 * left out.
 *
 * @param component_imports - import paths, matched exactly
 */
export const resolve_component_names = (
	ast: AST.Root,
	component_imports: Array<string>
): Map<string, ResolvedComponentImport> => {
	const names: Map<string, ResolvedComponentImport> = new Map();
	for (const script of [ast.instance, ast.module]) {
		if (!script) continue;
		for (const node of script.content.body) {
			if (node.type !== 'ImportDeclaration') continue;
			if (!component_imports.includes(node.source.value as string)) continue;
			// Skip `import type` declarations — estree types don't declare importKind,
			// but Svelte's parser preserves it from the TypeScript syntax.
			if ((node as any).importKind === 'type') continue;
			for (const specifier of node.specifiers) {
				if (specifier.type === 'ImportNamespaceSpecifier') continue;
				// Skip `import {type Foo}` specifiers
				if ((specifier as any).importKind === 'type') continue;
				names.set(specifier.local.name, { import_node: node, specifier });
			}
		}
	}
	return names;
};

/**
 * The offset to insert imports at: the end of the last import, or right after the opening
 * `<script>` tag when there are none.
 */
export const find_import_insert_position = (script: AST.Script): number => {
	let last_import_end = -1;
	for (const node of script.content.body) {
		if (node.type === 'ImportDeclaration') {
			// Svelte's parser always provides position data on AST nodes
			last_import_end = (node as unknown as AST.BaseNode).end;
		}
	}
	if (last_import_end !== -1) {
		return last_import_end;
	}
	return (script.content as unknown as AST.BaseNode).start;
};

/**
 * Import statements, one to a line, with no newline before the first or after the last. The
 * default imports come first, then one statement for each path with named imports.
 *
 * @param imports - keyed by local name, which for a named import is also the exported name
 * @param indent - what each line starts with, a tab when omitted
 */
export const generate_import_lines = (
	imports: Map<string, PreprocessImportInfo>,
	indent: string = '\t'
): string => {
	const default_imports: Array<[string, string]> = [];
	const named_by_path: Map<string, Array<string>> = new Map();

	for (const [name, { path, kind }] of imports) {
		if (kind === 'default') {
			default_imports.push([name, path]);
		} else {
			let names = named_by_path.get(path);
			if (!names) {
				names = [];
				named_by_path.set(path, names);
			}
			names.push(name);
		}
	}

	const lines: Array<string> = [];
	for (const [name, path] of default_imports) {
		lines.push(`${indent}import ${name} from '${path}';`);
	}
	for (const [path, names] of named_by_path) {
		lines.push(`${indent}import {${names.join(', ')}} from '${path}';`);
	}
	return lines.join('\n');
};

/**
 * The fields, by node type, whose `Identifier` isn't a reference, such as the `property` of
 * `obj.Mdz`. An entry with `when_not_computed` doesn't apply to `obj[Mdz]`, where it is one.
 *
 * A missing entry makes `has_identifier_in_tree` report a reference that isn't one, which only
 * keeps code that could go. A wrong entry hides a real one, and a caller then removes code in use.
 */
const NON_REFERENCE_FIELDS: Map<
	string,
	Array<{ field: string; when_not_computed?: boolean }>
> = new Map([
	['MemberExpression', [{ field: 'property', when_not_computed: true }]],
	['Property', [{ field: 'key', when_not_computed: true }]],
	['PropertyDefinition', [{ field: 'key', when_not_computed: true }]],
	['MethodDefinition', [{ field: 'key', when_not_computed: true }]],
	['LabeledStatement', [{ field: 'label' }]],
	['BreakStatement', [{ field: 'label' }]],
	['ContinueStatement', [{ field: 'label' }]]
]);

/**
 * Whether an `Identifier` named `name` is in an AST subtree. The property in `obj.name`, a plain
 * object or class key, and a label don't count. Other names do even when they aren't references,
 * such as a declaration that shadows `name` or a key in a type.
 *
 * Some references in a Svelte component aren't `Identifier` nodes with that name and are missed,
 * such as a component tag (`<Mdz />`), a directive's own name (`use:tooltip`), the shorthand
 * `style:color`, and a store read (`$count`). Before removing what `name` refers to, check for
 * those separately.
 *
 * @param skip - nodes to leave out along with what is under them, such as the import to remove
 */
export const has_identifier_in_tree = (
	node: unknown,
	name: string,
	skip?: Set<unknown>
): boolean => {
	if (node === null || node === undefined || typeof node !== 'object') return false;
	if (skip?.has(node)) return false;
	if (Array.isArray(node)) {
		return node.some((child) => has_identifier_in_tree(child, name, skip));
	}
	const record = node as Record<string, unknown>;
	if (record.type === 'Identifier' && record.name === name) return true;
	const rules = NON_REFERENCE_FIELDS.get(record.type as string);
	for (const key of Object.keys(record)) {
		if (rules?.some((r) => r.field === key && (!r.when_not_computed || !record.computed))) {
			continue;
		}
		if (has_identifier_in_tree(record[key], name, skip)) return true;
	}
	return false;
};

/**
 * Escapes text to go between tags in Svelte markup: `{`, `}`, `<`, and `&`. An entity in `text` is
 * escaped again and renders as written. Quotes aren't escaped, so this isn't for attribute values.
 */
export const escape_svelte_text = (text: string): string =>
	// one pass, since the replacements for braces contain braces
	text.replace(/[{}<&]/g, (ch) => {
		switch (ch) {
			case '{':
				return "{'{'}";
			case '}':
				return "{'}'}";
			case '<':
				return '&lt;';
			case '&':
				return '&amp;';
			default:
				return ch;
		}
	});

/**
 * Removes a variable declaration, with its indentation and the newline after it. All of its
 * declarators go, so check first that `declaration_node.declarations.length` is 1.
 *
 * @param s - a `MagicString` over `source`
 */
export const remove_variable_declaration = (
	s: { remove: (start: number, end: number) => unknown },
	declaration_node: VariableDeclaration & { start: number; end: number },
	source: string
): void => {
	remove_positioned_node(s, declaration_node, source);
};

/**
 * Removes an import statement, with its indentation and the newline after it.
 *
 * @param s - a `MagicString` over `source`
 */
export const remove_import_declaration = (
	s: { remove: (start: number, end: number) => unknown },
	import_node: ImportDeclaration & { start: number; end: number },
	source: string
): void => {
	remove_positioned_node(s, import_node, source);
};

const remove_positioned_node = (
	s: { remove: (start: number, end: number) => unknown },
	node: { start: number; end: number },
	source: string
): void => {
	let start: number = node.start;
	let end: number = node.end;

	// Consume trailing newline
	if (source[end] === '\n') {
		end++;
	} else if (source[end] === '\r' && source[end + 1] === '\n') {
		end += 2;
	}

	// Consume leading whitespace on the same line
	while (start > 0 && (source[start - 1] === '\t' || source[start - 1] === ' ')) {
		start--;
	}

	s.remove(start, end);
};

/**
 * Removes one specifier from an import that has others, by writing the statement again without it.
 * When it is the only one this does nothing, and `additional_lines` isn't written either: use
 * `remove_import_declaration`.
 *
 * The new statement leaves out comments, import attributes, and any `type` keyword.
 *
 * @param s - a `MagicString` over `source`
 * @param additional_lines - text to put right after the statement, starting with its own newline.
 *   New imports that would go at the end of this statement belong here, since the overwrite
 *   discards an earlier `appendLeft` at that offset.
 */
export const remove_import_specifier = (
	s: { overwrite: (start: number, end: number, content: string) => unknown },
	node: ImportDeclaration & { start: number; end: number },
	specifier_to_remove: ImportDeclaration['specifiers'][number],
	source: string,
	additional_lines: string = ''
): void => {
	const remaining = node.specifiers.filter((spec) => spec !== specifier_to_remove);
	if (remaining.length === 0) return;

	const source_path = node.source.value as string;

	// Reconstruct the import statement
	const default_specs = remaining.filter((sp) => sp.type === 'ImportDefaultSpecifier');
	const named_specs = remaining.filter(
		(sp) => sp.type === 'ImportSpecifier' || sp.type === 'ImportNamespaceSpecifier'
	);

	let import_clause = '';
	if (default_specs.length > 0) {
		import_clause = default_specs[0]!.local.name;
		if (named_specs.length > 0) {
			import_clause += `, {${format_named_specifiers(named_specs)}}`;
		}
	} else if (named_specs.length > 0) {
		import_clause = `{${format_named_specifiers(named_specs)}}`;
	}

	const reconstructed = `import ${import_clause} from '${source_path}';`;

	// Find leading whitespace to preserve indentation
	let line_start = node.start;
	while (line_start > 0 && (source[line_start - 1] === '\t' || source[line_start - 1] === ' ')) {
		line_start--;
	}
	const indent = source.slice(line_start, node.start);

	s.overwrite(line_start, node.end, `${indent}${reconstructed}${additional_lines}`);
};

const format_named_specifiers = (specs: Array<ImportDeclaration['specifiers'][number]>): string =>
	specs
		.map((spec) => {
			if (spec.type === 'ImportNamespaceSpecifier') return `* as ${spec.local.name}`;
			if (spec.type !== 'ImportSpecifier') return spec.local.name;
			const imported_name =
				spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value;
			if (imported_name !== spec.local.name) {
				return `${imported_name} as ${spec.local.name}`;
			}
			return spec.local.name;
		})
		.join(', ');

/**
 * Reports that preprocessing failed, by throwing or with `console.error`. After logging it
 * returns, so the caller has to go on without a result.
 *
 * @param prefix - what the message starts with, such as `'[fuz-mdz]'`
 * @throws Error with `error` as its `cause`, when `on_error` is `'throw'`
 */
export const handle_preprocess_error = (
	error: unknown,
	prefix: string,
	filename: string | undefined,
	on_error: 'throw' | 'log'
): void => {
	const message = `${prefix} Preprocessing failed${
		filename ? ` in ${filename}` : ''
	}: ${to_error_message(error)}`;
	if (on_error === 'throw') {
		throw new Error(message, { cause: error });
	}
	// eslint-disable-next-line no-console
	console.error(message);
};
