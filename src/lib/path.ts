/**
 * Reads and builds paths as text, never touching the filesystem.
 *
 * Each `posix_*` function reads paths as its namesake on `posix` from `node:path` does, without
 * importing it, so it loads where `node:path` doesn't, a browser among them.
 *
 * @module
 */

import type { Flavored } from '@fuzdev/fuz_schema/schema.ts';

import { reset_regexp } from './regexp.ts';

/** An absolute path on the filesystem. Named "id" to be consistent with Rollup. */
export type PathId = Flavored<string, 'PathId'>;

export interface PathInfo {
	id: PathId;
	is_directory: boolean;
}

export interface ResolvedPath extends PathInfo {
	/** The path that `id` was resolved from. */
	path: string;
}

/** Returns whether to keep a path. */
export type PathFilter = (path: string, is_directory: boolean) => boolean;

/** Returns whether to keep a file, the `PathFilter` for paths known not to be directories. */
export type FileFilter = (path: string) => boolean;

/**
 * The decoded path of a `URL`. A string is returned as given, even when it's the text of a
 * `file:` URL.
 *
 * @throws URIError if the URL's path has a malformed percent escape
 */
export const to_file_path = (path_or_url: string | URL): string =>
	typeof path_or_url === 'string' ? path_or_url : decodeURIComponent(path_or_url.pathname);

/**
 * The characters `to_file_url` keeps as written, the ones `pathToFileURL` keeps. Any other is
 * percent-encoded as UTF-8, a lone surrogate as U+FFFD, as `TextEncoder` encodes it.
 */
const FILE_URL_KEPT_MATCHER = /^[!$&'()*+,\-./0-9:;=@A-Z_a-z]$/;

const text_encoder = new TextEncoder();

/**
 * The `file:` URL of an absolute path, as `pathToFileURL(path).href` from `node:url` writes it
 * on POSIX. The path is normalized first, and keeps a trailing slash.
 *
 * To read the path back, use `to_file_path(new URL(url))`. `to_file_path` returns a string as
 * given, so it needs the `URL`.
 *
 * @throws TypeError if `path` isn't absolute, where `pathToFileURL` would resolve it against
 * the working directory
 */
export const to_file_url = (path: string): string => {
	if (!path.startsWith('/')) throw new TypeError(`to_file_url takes an absolute path: ${path}`);
	let resolved = posix_resolve('/', path);
	if (resolved !== '/' && path.endsWith('/')) resolved += '/';
	let url = 'file://';
	for (const char of resolved) {
		if (FILE_URL_KEPT_MATCHER.test(char)) {
			url += char;
		} else {
			for (const byte of text_encoder.encode(char)) {
				url += '%' + byte.toString(16).toUpperCase().padStart(2, '0');
			}
		}
	}
	return url;
};

/**
 * `path` with `.` segments and repeated slashes dropped, and each `..` cancelling the segment
 * before it, as `posix.normalize` from `node:path`.
 *
 * An absolute path never climbs above `/`, and a relative one keeps the `..` segments it can't
 * cancel. A trailing slash is kept. An empty result is `.`, or `./` with a trailing slash.
 *
 * A `..` cancels the segment before it even when that segment is a symlink, so the result can
 * name a different file than `path` does.
 */
export const posix_normalize = (path: string): string => {
	if (path === '') return '.';
	const absolute = path.startsWith('/');
	const trailing = path.endsWith('/');
	const segments: Array<string> = [];
	for (const segment of path.split('/')) {
		if (segment === '' || segment === '.') continue;
		if (segment !== '..') segments.push(segment);
		else if (segments.length > 0 && segments.at(-1) !== '..') segments.pop();
		else if (!absolute) segments.push('..');
	}
	const joined = segments.join('/');
	if (joined === '') return absolute ? '/' : trailing ? './' : '.';
	return (absolute ? '/' : '') + joined + (trailing ? '/' : '');
};

/**
 * The non-empty `parts` joined by `/` and normalized (`posix_normalize`), or `.` when every one
 * is empty, as `posix.join` from `node:path`.
 */
export const posix_join = (...parts: ReadonlyArray<string>): string => {
	const joined = parts.filter((part) => part !== '').join('/');
	return joined === '' ? '.' : posix_normalize(joined);
};

/**
 * `path` against the absolute directory `base`, normalized and without a trailing slash,
 * as `posix.resolve(base, path)` from `node:path`: an absolute `path` stands alone.
 *
 * @throws TypeError if `base` isn't absolute, where `posix.resolve` would resolve it against
 * the working directory
 */
export const posix_resolve = (base: string, path: string): string => {
	if (!base.startsWith('/')) throw new TypeError(`posix_resolve takes an absolute base: ${base}`);
	const resolved = posix_normalize(path.startsWith('/') ? path : base + '/' + path);
	return resolved.length > 1 && resolved.endsWith('/') ? resolved.slice(0, -1) : resolved;
};

/**
 * The directory part of `path`, trailing slashes ignored, as `posix.dirname` from `node:path`:
 * `/` for `/a`, and `.` for `a`.
 */
export const posix_dirname = (path: string): string => {
	if (path === '') return '.';
	const absolute = path.startsWith('/');
	let end = -1;
	let in_trailing_slashes = true;
	for (let i = path.length - 1; i >= 1; i--) {
		if (path[i] === '/') {
			if (!in_trailing_slashes) {
				end = i;
				break;
			}
		} else {
			in_trailing_slashes = false;
		}
	}
	if (end === -1) return absolute ? '/' : '.';
	if (absolute && end === 1) return '//';
	return path.slice(0, end);
};

/**
 * The last segment of `path`, trailing slashes ignored, as `posix.basename(path, suffix)`
 * from `node:path`. Without a `suffix`, it's `''` for `/` and for an empty path.
 *
 * @param suffix - an ending to drop, like `.ts`. A segment equal to it is kept, as in `/a/.ts`,
 * unless it's the whole of `path`.
 */
export const posix_basename = (path: string, suffix?: string): string => {
	let start = 0;
	let end = -1;
	if (suffix !== undefined && suffix.length > 0 && suffix.length <= path.length) {
		// Some odd results here are `posix.basename`'s own. A `suffix` equal to the whole `path`
		// gives `''`. One that matches the segment's end and reaches past its start keeps the
		// trailing slashes: `('/ab/', 'xab')` gives `ab/`. A `path` of only slashes comes back whole.
		if (suffix === path) return '';
		// the index in `suffix` still to match, from its end, or -1 once it's matched or failed
		let suffix_index = suffix.length - 1;
		let segment_end = -1;
		for (let i = path.length - 1; i >= 0; i--) {
			const char = path[i];
			if (char === '/') {
				if (segment_end !== -1) {
					start = i + 1;
					break;
				}
			} else {
				if (segment_end === -1) segment_end = i + 1;
				if (suffix_index >= 0) {
					if (char === suffix[suffix_index]) {
						if (--suffix_index === -1) end = i;
					} else {
						suffix_index = -1;
						end = segment_end;
					}
				}
			}
		}
		if (start === end) end = segment_end;
		else if (end === -1) end = path.length;
		return path.slice(start, end);
	}
	for (let i = path.length - 1; i >= 0; i--) {
		if (path[i] === '/') {
			if (end !== -1) {
				start = i + 1;
				break;
			}
		} else if (end === -1) {
			end = i + 1;
		}
	}
	return end === -1 ? '' : path.slice(start, end);
};

/**
 * The extension of `path`'s last segment, from its last `.`, as `posix.extname`
 * from `node:path`: `''` when the segment has no `.` but a leading one, or is `..`.
 */
export const posix_extname = (path: string): string => {
	const base = posix_basename(path);
	const index = base.lastIndexOf('.');
	return index <= 0 || base === '..' ? '' : base.slice(index);
};

/**
 * The path from the absolute directory `from` to the absolute `to`, as `posix.relative`
 * from `node:path`: `''` when they name the same path, and otherwise a `..` for each segment of
 * `from` below their common ancestor, then the rest of `to`.
 *
 * @throws TypeError if either isn't absolute, where `posix.relative` would resolve it against
 * the working directory
 */
export const posix_relative = (from: string, to: string): string => {
	if (!from.startsWith('/') || !to.startsWith('/')) {
		throw new TypeError(`posix_relative takes absolute paths: ${from}, ${to}`);
	}
	const from_parts = to_resolved_segments(posix_resolve('/', from));
	const to_parts = to_resolved_segments(posix_resolve('/', to));
	let common = 0;
	while (
		common < from_parts.length &&
		common < to_parts.length &&
		from_parts[common] === to_parts[common]
	) {
		common++;
	}
	return [...from_parts.slice(common).map(() => '..'), ...to_parts.slice(common)].join('/');
};

/** The segments of a resolved absolute path, none for `/`. */
const to_resolved_segments = (resolved: string): Array<string> =>
	resolved === '/' ? [] : resolved.slice(1).split('/');

/**
 * Each ancestor of `path` below the root, outermost first, and then `path` itself. An absolute
 * path gives absolute ones, and a path with no segments gives none. `.` and `..` segments are
 * dropped, not resolved, so `a/../b` gives `a` and `a/b`.
 *
 * @example
 * ```ts
 * parse_path_parts('./foo/bar/baz.ts') // => ['foo', 'foo/bar', 'foo/bar/baz.ts']
 * ```
 */
export const parse_path_parts = (path: string): Array<string> => {
	const segments = parse_path_segments(path);
	let current_path = path.startsWith('/') ? '/' : '';
	return segments.map((segment) => {
		if (current_path && current_path !== '/') {
			current_path += '/';
		}
		current_path += segment;
		return current_path;
	});
};

/**
 * The names in `path`, in order. `.` and `..` segments are dropped, not resolved, so `a/../b`
 * gives `a` and `b`.
 *
 * @example
 * ```ts
 * parse_path_segments('/foo/bar/baz.ts') // => ['foo', 'bar', 'baz.ts']
 * ```
 */
export const parse_path_segments = (path: string): Array<string> =>
	path.split('/').filter((s) => s && s !== '.' && s !== '..');

/** One segment of a path, or the separator before one. */
export type PathPiece =
	| {
			type: 'piece';
			/** The absolute path up to and including this segment. */
			path: PathId;
			name: string;
	  }
	| {
			type: 'separator';
			/** The absolute path of the directory that this separator follows, `/` for the first. */
			path: PathId;
	  };

/**
 * The segments of a path with a separator before each, as a breadcrumb shows them. A relative
 * path is read as absolute, so the first piece is the separator `/`. A path with no segments,
 * such as `/`, gives an empty array. `.` and `..` segments are dropped, not resolved.
 */
export const parse_path_pieces = (raw_path: string): Array<PathPiece> => {
	// TODO maybe rethink this API, it's a bit weird, but fits its usage for breadcrumbs
	const pieces: Array<PathPiece> = [];
	const path_segments = parse_path_segments(raw_path);
	if (path_segments.length) {
		pieces.push({ type: 'separator', path: '/' });
	}
	let path = '';
	for (let i = 0; i < path_segments.length; i++) {
		const path_segment = path_segments[i]!;
		path += '/' + path_segment;
		pieces.push({ type: 'piece', name: path_segment, path });
		if (i !== path_segments.length - 1) {
			pieces.push({ type: 'separator', path });
		}
	}
	return pieces;
};

/**
 * Whether `filename` matches any pattern of `exclude`. A missing or empty `filename` matches none.
 *
 * @param exclude - a string matches as a substring, and a `RegExp` by its `test` from the start of
 * `filename`, whatever its flags
 */
export const should_exclude_path = (
	filename: string | undefined,
	exclude: Array<string | RegExp>
): boolean => {
	if (!filename || exclude.length === 0) return false;
	return exclude.some((pattern) =>
		typeof pattern === 'string' ? filename.includes(pattern) : reset_regexp(pattern).test(filename)
	);
};

/**
 * Converts text to a lowercase slug for a URL: words of ASCII letters, digits, and `_`, joined
 * by `-`. Other characters are removed, so `'привет'` gives `''`.
 *
 * @param map_special_characters - whether to convert accented Latin letters like `ñ` to ASCII
 * ones instead of removing them. Some, such as `ł`, aren't covered. `false` is faster.
 */
export const slugify = (str: string, map_special_characters = true): string => {
	let s = str.toLowerCase();
	if (map_special_characters) {
		for (const mapper of get_special_char_mappers()) {
			s = mapper(s);
		}
	}
	return s
		.replace(/[^\s\w-]/g, '')
		.split(/[\s-]+/g) // collapse whitespace
		.filter(Boolean)
		.join('-'); // remove all `''`
};

/**
 * The characters `slugify` converts, each to the one at the same index of `special_char_to`, so
 * the two strings must stay the same length. Keep them lowercase, since `slugify` lowercases its
 * input first.
 *
 * @see https://stackoverflow.com/questions/1053902/how-to-convert-a-title-to-a-url-slug-in-jquery/5782563#5782563
 */
const special_char_from = 'áäâàãåÆþčçćďđéěëèêẽĕȇğíìîïıňñóöòôõøðřŕšşßťúůüùûýÿž';
const special_char_to = 'aaaaaaabcccddeeeeeeeegiiiiinnooooooorrssstuuuuuyyz';
let special_char_mappers: Array<(s: string) => string> | undefined;
const get_special_char_mappers = (): Array<(s: string) => string> => {
	if (special_char_mappers) return special_char_mappers;
	special_char_mappers = [];
	for (let i = 0, j = special_char_from.length; i < j; i++) {
		special_char_mappers.push((s) =>
			s.replaceAll(special_char_from.charAt(i), special_char_to.charAt(i))
		);
	}
	return special_char_mappers;
};
