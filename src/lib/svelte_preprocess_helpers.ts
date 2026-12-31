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
	Declaration,
	Expression,
	ImportDeclaration,
	ImportDefaultSpecifier,
	ImportSpecifier,
	Program,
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
 * Names are looked up without regard to scope, so `bindings` has to leave out a name that
 * something nearer declares again.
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
// resolution (`#lib` subpath imports, tsconfig paths), a variant of `build_static_bindings` for a
// `Program` node, and cache invalidation when the imported file changes. Start with relative
// .ts/.js only.

/**
 * The top-level `const`s of both scripts whose values are static strings, by name, for reading
 * expressions in the template.
 *
 * A value can use the names declared above it in the same script, and an instance value those of
 * the module script. A name the instance script declares again hides the module's.
 *
 * A name that the template declares again, such as an `{#each}` item or a snippet parameter, is
 * left out for the whole component, even where the `const` is what the template sees.
 */
export const build_static_bindings = (ast: AST.Root): Map<string, string> => {
	const bindings: Map<string, string> = new Map();
	for (const script of [ast.module, ast.instance]) {
		if (!script) continue;
		// a name declared here hides the module's, whether or not its own value is static
		delete_script_names(bindings, script);
		for (const statement of script.content.body) {
			const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
			if (node?.type !== 'VariableDeclaration' || node.kind !== 'const') continue;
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
	// after both scripts, whose own values the template can't change
	delete_template_names(bindings, ast);
	return bindings;
};

/**
 * Deletes the names that `patterns` declare. A name that is only read in a pattern, such as in a
 * default value, is deleted too, which leaves work for the runtime but never gives a wrong result.
 * One that is only in a type annotation is kept.
 */
const delete_declared_names = (names: Map<string, unknown>, patterns: Array<unknown>): void => {
	const annotations: Set<unknown> = new Set();
	collect_type_annotations(patterns, annotations);
	for (const name of names.keys()) {
		if (patterns.some((p) => p === name || has_identifier_in_tree(p, name, annotations))) {
			names.delete(name);
		}
	}
};

/** Collects the outermost type annotations under `node`, such as the `: T` of a parameter. */
const collect_type_annotations = (node: unknown, annotations: Set<unknown>): void => {
	if (node === null || typeof node !== 'object') return;
	if ((node as { type?: unknown }).type === 'TSTypeAnnotation') {
		annotations.add(node);
		return;
	}
	for (const child of Object.values(node)) collect_type_annotations(child, annotations);
};

/** Deletes the names that a script declares for the whole of it (`delete_declared_names`). */
const delete_script_names = (names: Map<string, unknown>, script: AST.Script): void => {
	const patterns: Array<unknown> = script.content.body.flatMap((node) =>
		get_declared_patterns(node.type === 'ExportNamedDeclaration' ? node.declaration : node)
	);
	collect_nested_vars(script.content.body, patterns);
	delete_declared_names(names, patterns);
};

/** Deletes the names that the template declares (`delete_declared_names`). */
const delete_template_names = (names: Map<string, unknown>, ast: AST.Root): void => {
	const patterns: Array<unknown> = [];
	collect_template_patterns(ast.fragment, patterns);
	delete_declared_names(names, patterns);
};

/** The identifiers and destructuring patterns that a script's statement declares. */
const get_declared_patterns = (
	node: Program['body'][number] | Declaration | null | undefined
): Array<unknown> => {
	if (!node) return [];
	if (node.type === 'VariableDeclaration') return node.declarations.map((d) => d.id);
	if (node.type === 'ImportDeclaration') return node.specifiers.map((sp) => sp.local);
	// functions and classes, and TypeScript's own declarations, such as enums
	return 'id' in node ? [node.id] : [];
};

/**
 * Collects the names of every `var` under `node`, since one in a block belongs to the whole script.
 * One in a function is collected too, which only costs a static value.
 */
const collect_nested_vars = (node: unknown, patterns: Array<unknown>): void => {
	if (node === null || typeof node !== 'object') return;
	if (!Array.isArray(node)) {
		const n = node as VariableDeclaration;
		if (n.type === 'VariableDeclaration' && n.kind === 'var') {
			patterns.push(...get_declared_patterns(n));
		}
	}
	for (const child of Object.values(node)) collect_nested_vars(child, patterns);
};

/** Collects what the template declares, as patterns, or as strings where the AST has only a name. */
const collect_template_patterns = (node: unknown, patterns: Array<unknown>): void => {
	if (node === null || typeof node !== 'object') return;
	if (Array.isArray(node)) {
		for (const child of node) collect_template_patterns(child, patterns);
		return;
	}
	const n = node as
		| AST.EachBlock
		| AST.SnippetBlock
		| AST.AwaitBlock
		| AST.ConstTag
		| AST.DeclarationTag
		| AST.LetDirective;
	switch (n.type) {
		case 'EachBlock':
			patterns.push(n.context, n.index);
			break;
		case 'SnippetBlock':
			patterns.push(n.expression, n.parameters);
			break;
		case 'AwaitBlock':
			patterns.push(n.value, n.error);
			break;
		case 'ConstTag':
		case 'DeclarationTag':
			patterns.push(...get_declared_patterns(n.declaration));
			break;
		case 'LetDirective':
			patterns.push(n.expression ?? n.name);
			break;
	}
	for (const child of Object.values(node)) collect_template_patterns(child, patterns);
};

/**
 * The local names imported from `component_imports` in either script, with the nodes needed to
 * remove each import. An aliased import is under its alias. Namespace and type-only imports are
 * left out.
 *
 * An import of the module script is left out when the instance script declares its name again. A
 * name that the template declares again, such as a snippet parameter, is left out for the whole
 * component, as in `build_static_bindings`.
 *
 * @param component_imports - import paths, matched exactly
 */
export const resolve_component_names = (
	ast: AST.Root,
	component_imports: Array<string>
): Map<string, ResolvedComponentImport> => {
	const names: Map<string, ResolvedComponentImport> = new Map();
	const module_names: Map<string, ResolvedComponentImport> = new Map();
	for (const script of [ast.instance, ast.module]) {
		if (!script) continue;
		const script_names = script === ast.module ? module_names : names;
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
				script_names.set(specifier.local.name, { import_node: node, specifier });
			}
		}
	}
	if (ast.instance) delete_script_names(module_names, ast.instance);
	for (const [name, resolved] of module_names) names.set(name, resolved);
	delete_template_names(names, ast);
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
 * @param indent - what each line starts with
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
 * A missing entry makes `has_identifier_in_tree` report a reference that isn't one, which keeps
 * code that could go, or costs `build_static_bindings` a static value. A wrong entry hides a real
 * one, and a caller then removes code in use.
 */
const NON_REFERENCE_FIELDS: Map<
	string,
	Array<{ field: string; when_not_computed?: boolean }>
> = new Map([
	['MemberExpression', [{ field: 'property', when_not_computed: true }]],
	['Property', [{ field: 'key', when_not_computed: true }]],
	['PropertyDefinition', [{ field: 'key', when_not_computed: true }]],
	['MethodDefinition', [{ field: 'key', when_not_computed: true }]],
	['TSPropertySignature', [{ field: 'key', when_not_computed: true }]],
	['TSMethodSignature', [{ field: 'key', when_not_computed: true }]],
	['LabeledStatement', [{ field: 'label' }]],
	['BreakStatement', [{ field: 'label' }]],
	['ContinueStatement', [{ field: 'label' }]]
]);

/**
 * Whether a directive refers to a variable by its own name, which the AST has as a string:
 * `style:color` with no value, `use:tooltip`, and `use:actions.tooltip`, which refers to `actions`.
 */
const is_directive_reference = (node: Record<string, unknown>, name: string): boolean => {
	switch (node.type) {
		case 'StyleDirective':
			return node.value === true && node.name === name;
		case 'UseDirective':
		case 'TransitionDirective':
		case 'AnimateDirective':
			return (node.name as string).split('.')[0] === name;
		default:
			return false;
	}
};

/**
 * Whether an AST subtree has an `Identifier` named `name`, or a directive that refers to it by its
 * own name, such as `use:name` or the shorthand `style:name`. The property in `obj.name`, a plain
 * key in an object, class, or object type, and a label don't count. Other names do even when they
 * aren't references, such as a declaration that shadows `name`.
 *
 * Some references in a Svelte component are missed, such as a component tag (`<Mdz />`) and a store
 * read (`$count`). Before removing what `name` refers to, check for those separately.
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
	if (is_directive_reference(record, name)) return true;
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
 * The new statement leaves out comments.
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

	// Reconstruct the import statement
	const clauses: Array<string> = [];
	const named_specs: Array<ImportSpecifier> = [];
	for (const spec of remaining) {
		if (spec.type === 'ImportDefaultSpecifier') {
			clauses.push(spec.local.name);
		} else if (spec.type === 'ImportNamespaceSpecifier') {
			clauses.push(`* as ${spec.local.name}`);
		} else {
			named_specs.push(spec);
		}
	}
	if (named_specs.length > 0) {
		clauses.push(`{${named_specs.map(format_named_specifier).join(', ')}}`);
	}

	const reconstructed = `import ${format_type_keyword(node)}${clauses.join(', ')} from ${format_string(
		node.source.value as string
	)}${format_import_attributes(node)};`;

	// Find leading whitespace to preserve indentation
	let line_start = node.start;
	while (line_start > 0 && (source[line_start - 1] === '\t' || source[line_start - 1] === ' ')) {
		line_start--;
	}
	const indent = source.slice(line_start, node.start);

	s.overwrite(line_start, node.end, `${indent}${reconstructed}${additional_lines}`);
};

const format_named_specifier = (spec: ImportSpecifier): string => {
	const { imported, local } = spec;
	const imported_name =
		imported.type === 'Identifier' ? imported.name : format_string(imported.value as string);
	return (
		format_type_keyword(spec) +
		(imported_name === local.name ? local.name : `${imported_name} as ${local.name}`)
	);
};

/** `importKind` isn't in the estree types, but Svelte's parser sets it from the TypeScript syntax. */
const format_type_keyword = (node: ImportDeclaration | ImportSpecifier): string =>
	(node as { importKind?: string }).importKind === 'type' ? 'type ' : '';

const format_import_attributes = (node: ImportDeclaration): string => {
	// Svelte's parser leaves the field off in a TypeScript script when there are none
	const attributes = (node.attributes as ImportDeclaration['attributes'] | undefined) ?? [];
	if (attributes.length === 0) return '';
	const formatted = attributes.map(({ key, value }) => {
		const name = key.type === 'Identifier' ? key.name : format_string(key.value as string);
		return `${name}: ${format_string(value.value as string)}`;
	});
	return ` with {${formatted.join(', ')}}`;
};

/** A string literal in single quotes, or in double quotes when those wouldn't hold it as is. */
const format_string = (value: string): string =>
	/['\\\n\r]/.test(value) ? JSON.stringify(value) : `'${value}'`;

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
