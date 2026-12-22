/**
 * Derives a package's URLs, names, and published status from the fields of its `package.json`.
 * It works on the text alone: no URL is fetched or checked to exist.
 *
 * @module
 */

import { ensure_end, strip_end, strip_start } from './string.ts';
import type { PackageJson } from './package_json.ts';

/**
 * The GitHub page of a file on the repo's `main` branch, whatever its default branch is.
 *
 * @param repo_url - without a trailing slash, as `repo_url_parse` returns it
 * @param file_path - relative to the repo root, and not URL-encoded here
 * @param line - 1-based
 *
 * @example
 * ```ts
 * url_github_file('https://github.com/foo/bar', './src/index.ts', 42)
 * // => 'https://github.com/foo/bar/blob/main/src/index.ts#L42'
 * ```
 */
export const url_github_file = (repo_url: string, file_path: string, line?: number): string => {
	const clean_path = file_path.replace(/^\.\//, '');
	const base = `${repo_url}/blob/main/${clean_path}`;
	return line ? `${base}#L${line}` : base;
};

/**
 * The user or organization that owns a GitHub repo, or `null` when `repo_url` isn't
 * `https://github.com/` followed by an owner. Other forms of a GitHub URL, such as
 * `git@github.com:owner/repo`, give `null` too.
 *
 * @example
 * ```ts
 * repo_url_github_owner('https://github.com/fuzdev/fuz_ui') // => 'fuzdev'
 * ```
 */
export const repo_url_github_owner = (repo_url: string): string | null => {
	const stripped = strip_start(repo_url, 'https://github.com/');
	if (stripped === repo_url) return null;
	const parts = stripped.split('/');
	return parts[0] || null;
};

/** The package's page on npmjs.com. */
export const url_npm_package = (package_name: string): string =>
	'https://www.npmjs.com/package/' + package_name;

/**
 * A package's logo URL, or `null` without a homepage.
 *
 * @param logo - the `logo` field of `package.json`, appended to `homepage_url` as a path beneath
 * it, even when it starts with a slash or is itself a URL. When it's missing or empty,
 * `favicon.png` is used.
 *
 * @example
 * ```ts
 * url_logo('https://fuz.dev', 'logo.svg') // => 'https://fuz.dev/logo.svg'
 * ```
 */
export const url_logo = (homepage_url: string | null, logo: string | undefined): string | null =>
	homepage_url
		? ensure_end(homepage_url, '/') + (logo ? strip_start(logo, '/') : 'favicon.png')
		: null;

/**
 * Whether a package looks published, a guess that doesn't ask npm: it has `exports`, isn't
 * `private`, and its version isn't `0.0.1`, taken as the version of a package never released. A
 * missing version passes.
 */
export const package_is_published = (package_json: PackageJson): boolean => {
	return !package_json.private && !!package_json.exports && package_json.version !== '0.0.1';
};

/**
 * A package name without its scope, which is the repo's name when the repo is named after the
 * package.
 *
 * @throws Error if `name` starts with `@` and has no `/`
 *
 * @example
 * ```ts
 * repo_name_parse('@fuzdev/fuz_ui') // => 'fuz_ui'
 * repo_name_parse('lodash') // => 'lodash'
 * ```
 */
export const repo_name_parse = (name: string): string => {
	if (name[0] === '@') {
		const parts = name.split('/');
		if (parts.length < 2) {
			throw new Error(`invalid scoped package name: "${name}" (expected format: @org/package)`);
		}
		return parts[1]!;
	}
	return name;
};

/**
 * The URL in the `repository` field of a `package.json`, without a `git+` prefix, a `.git`
 * suffix, or a trailing slash. It's `null` when the field is missing or has no URL.
 *
 * Nothing is converted to `https:`, so an npm shorthand like `github:foo/bar` comes back as is,
 * and an `ssh:` URL stays one.
 *
 * @example
 * ```ts
 * repo_url_parse({type: 'git', url: 'git+https://github.com/foo/bar.git'})
 * // => 'https://github.com/foo/bar'
 * ```
 */
export const repo_url_parse = (repository: PackageJson['repository']): string | null => {
	if (!repository) return null;
	const url = typeof repository === 'string' ? repository : repository.url;
	if (!url) return null;
	// Strip the trailing slash first so a `.git/` suffix still has its `.git` removed.
	return strip_start(strip_end(strip_end(url, '/'), '.git'), 'git+');
};
