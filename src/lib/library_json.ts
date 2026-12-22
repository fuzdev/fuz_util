/**
 * Library metadata: the curated package identity paired with analyzed source.
 *
 * @module
 */

import type { ModuleJsonInput } from 'svelte-docinfo/types.js';

import { pkg_json_from_package_json, pkg_json_keys, type PkgJson } from './pkg_json.ts';
import type { PackageJson } from './package_json.ts';

/**
 * A library's modules as analyzed by `svelte-docinfo`. Its Vite plugin and CLI leave out empty arrays
 * and `false` flags, so the type is `ModuleJsonInput`, where those fields are optional.
 *
 * `svelte-docinfo` is an optional peer dependency. Install it to type `modules`, whose items are
 * otherwise `any`.
 */
export interface SourceJson {
	modules?: Array<ModuleJsonInput>;
}

/**
 * A library's package metadata and analyzed source. Derived values, such as its npm URL or whether
 * it's published, aren't stored here, so they can't go stale. A consumer computes them, as fuz_ui's
 * `Library` class does.
 */
export interface LibraryJson {
	pkg_json: PkgJson;
	source_json: SourceJson;
}

/**
 * Builds a `LibraryJson`, stripping `package_json` with `pkg_json_from_package_json`, so it can be
 * a full `package.json`.
 *
 * @param keys - the fields of `package_json` to keep. When fuz_ui's `vite_plugin_pkg_json` was given
 *   its own `keys`, pass the same list here: a field missing from either one is dropped silently.
 */
export const library_json_from_modules = (
	package_json: PackageJson,
	modules: SourceJson['modules'],
	keys: ReadonlyArray<keyof PackageJson> = pkg_json_keys
): LibraryJson => ({
	pkg_json: pkg_json_from_package_json(package_json, keys),
	source_json: { modules }
});
