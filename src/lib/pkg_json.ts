/**
 * The subset of `package.json` that is safe to publish: a package's identity, for client bundles and
 * rendered pages, without its `scripts`, `dependencies`, and other config.
 *
 * `pkg_json_keys` decides both the `PkgJson` type and what `pkg_json_from_package_json` keeps by
 * default. fuz_ui's `vite_plugin_pkg_json` serves the subset as the module `virtual:pkg.json`.
 *
 * @module
 */

import type { PackageJson } from './package_json.ts';

/**
 * The `package.json` fields that a `PkgJson` keeps. A field added here reaches client bundles.
 * `version`, `private` and `exports` are needed by `package_is_published`.
 */
export const pkg_json_keys = [
	'name',
	'version',
	'private',
	'description',
	'tagline',
	'glyph',
	'logo',
	'logo_alt',
	'license',
	'homepage',
	'repository',
	'funding',
	'exports'
] as const satisfies ReadonlyArray<keyof PackageJson>;

export type PkgJsonKey = (typeof pkg_json_keys)[number];

/** Publish-safe subset of `PackageJson`. */
export type PkgJson = Pick<PackageJson, PkgJsonKey>;

/**
 * Copies the `keys` that are defined in `source`. A full `package.json` is also assignable to
 * `PkgJson`, so the compiler won't notice one that skipped this.
 *
 * @param keys - the fields to keep, `pkg_json_keys` by default. To add to them, pass
 *   `` [...pkg_json_keys, 'keywords'] ``. An added field is in the result but not in its type.
 */
export const pkg_json_from_package_json = (
	source: PackageJson,
	keys: ReadonlyArray<keyof PackageJson> = pkg_json_keys
): PkgJson => {
	const result: Record<string, unknown> = {};
	for (const key of keys) {
		if (source[key] !== undefined) result[key] = source[key];
	}
	return result as PkgJson;
};
