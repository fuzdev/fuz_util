import type { Flavored } from '@fuzdev/fuz_schema/schema.ts';

/**
 * An absolute path on the filesystem. Named "id" to be consistent with Rollup.
 */
export type PathId = Flavored<string, 'PathId'>;

/**
 * Basic information about a filesystem path.
 */
export interface PathInfo {
	id: PathId;
	is_directory: boolean;
}

/**
 * A resolved path with both the original path string and its absolute id.
 */
export interface ResolvedPath extends PathInfo {
	path: string;
}

/**
 * A filter function for paths, can distinguish between files and directories.
 */
export type PathFilter = (path: string, is_directory: boolean) => boolean;

/**
 * A filter function for file paths only.
 */
export type FileFilter = (path: string) => boolean;

/**
 * Converts a URL to a file path string, or returns the string as-is.
 */
export const to_file_path = (path_or_url: string | URL): string =>
	typeof path_or_url === 'string' ? path_or_url : decodeURIComponent(path_or_url.pathname);

// what a `file:` URL's path keeps as written, as `pathToFileURL` keeps it; anything else is
// percent-encoded as UTF-8, a lone surrogate as U+FFFD, as `TextEncoder` encodes it
const FILE_URL_KEPT_MATCHER = /^[!$&'()*+,\-./0-9:;=@A-Z_a-z]$/;

const text_encoder = new TextEncoder();

/**
 * The `file:` URL of the absolute path `path`, resolved as `posix_resolve` resolves it,
 * a trailing slash kept, as `pathToFileURL(path).href` from `node:url` writes it on POSIX:
 * a character that's URL syntax (`%`, `#`, `?`), not printable ASCII, or outside the set
 * `pathToFileURL` keeps is percent-encoded, so the URL names exactly the path.
 * `to_file_path(new URL(url))` reads the resolved path back (`to_file_path` returns a string
 * as given, so the URL string goes through `new URL` first).
 * @throws `TypeError` - when `path` isn't absolute, which `pathToFileURL` would read against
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
 * `path` with `.` segments and repeated slashes dropped and each `..` cancelling the segment
 * before it, as `posix.normalize` from `node:path`: an absolute path never climbs above `/`,
 * a relative one keeps the `..` segments it can't cancel, a trailing slash is kept,
 * and an empty result is `.` (`./` with a trailing slash).
 * The `posix_*` functions read paths as text and import nothing, so they load where `node:path`
 * doesn't, a browser among them. They never touch the filesystem: a `..` cancels the segment
 * before it whatever that segment names, a symlink included.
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
 * Unlike `posix.resolve`, it takes exactly two paths and never reads the working directory.
 * @throws `TypeError` - when `base` isn't absolute, which `posix.resolve` would read against
 * the working directory
 */
export const posix_resolve = (base: string, path: string): string => {
	if (!base.startsWith('/')) throw new TypeError(`posix_resolve takes an absolute base: ${base}`);
	const resolved = posix_normalize(path.startsWith('/') ? path : base + '/' + path);
	return resolved.length > 1 && resolved.endsWith('/') ? resolved.slice(0, -1) : resolved;
};

/**
 * The directory part of `path`, trailing slashes ignored, as `posix.dirname` from `node:path`:
 * `/` for a path just beneath the root, `.` for a relative path of one segment.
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
 * from `node:path`, `''` for `/` or an empty path.
 * A non-empty `suffix` no longer than `path` is dropped from the segment's end when the segment
 * ends with it and isn't equal to it. `posix.basename`'s other readings are kept too:
 * a `suffix` equal to the whole `path` gives `''`, a `suffix` that matches the end of the
 * segment and reaches past its start keeps `path`'s trailing slashes (`('/ab/', 'xab')` gives
 * `ab/`), and a `path` of only slashes comes back whole.
 * @param suffix - an extension or other ending to drop, like `.ts`
 */
export const posix_basename = (path: string, suffix?: string): string => {
	let start = 0;
	let end = -1;
	if (suffix !== undefined && suffix.length > 0 && suffix.length <= path.length) {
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
 * from `node:path`: `''` when they name the same path, `..` segments up to their common ancestor
 * otherwise.
 * @throws `TypeError` - when either isn't absolute, which `posix.relative` would read against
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

// the segments of a resolved absolute path, none for `/`
const to_resolved_segments = (resolved: string): Array<string> =>
	resolved === '/' ? [] : resolved.slice(1).split('/');

/**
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
 * Gets the individual parts of a path, ignoring dots and separators.
 * @example
 * ```ts
 * parse_path_segments('/foo/bar/baz.ts') // => ['foo', 'bar', 'baz.ts']
 * ```
 */
export const parse_path_segments = (path: string): Array<string> =>
	path.split('/').filter((s) => s && s !== '.' && s !== '..');

/**
 * A piece of a parsed path, either a path segment or separator.
 */
export type PathPiece =
	| {
			type: 'piece';
			path: PathId;
			name: string;
	  }
	| {
			type: 'separator';
			path: PathId;
	  };

/**
 * Treats all paths as absolute, so the first piece is always a `'/'` with type `'separator'`.
 * @todo maybe rethink this API, it's a bit weird, but fits the usage in `ui/Breadcrumbs.svelte`
 */
export const parse_path_pieces = (raw_path: string): Array<PathPiece> => {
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
 * Checks if a filename matches any exclusion pattern.
 *
 * Returns `false` when `filename` is `undefined`, empty string, or `exclude` is empty.
 * String patterns use substring matching. RegExp patterns use `.test()`.
 *
 * @param filename - the file path to check, or `undefined` for virtual files
 * @param exclude - array of string or RegExp exclusion patterns
 * @returns `true` if the file should be excluded from processing
 */
export const should_exclude_path = (
	filename: string | undefined,
	exclude: Array<string | RegExp>
): boolean => {
	if (!filename || exclude.length === 0) return false;
	return exclude.some((pattern) =>
		typeof pattern === 'string' ? filename.includes(pattern) : pattern.test(filename)
	);
};

/**
 * Converts a string into a URL-compatible slug.
 * @param map_special_characters - if `true`, characters like `ñ` are converted to their ASCII equivalents, runs around 5x faster when disabled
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
 * @see https://stackoverflow.com/questions/1053902/how-to-convert-a-title-to-a-url-slug-in-jquery/5782563#5782563
 */
const special_char_from = 'áäâàãåÆþčçćďđéěëèêẽĕȇğíìîïıňñóöòôõøðřŕšşßťúůüùûýÿž';
const special_char_to = 'aaaaaaabcccddeeeeeeeegiiiiinnooooooorrssstuuuuuyyz';
let special_char_mappers: Array<(s: string) => string> | undefined;
/**
 * Lazily constructs `special_char_mappers` which
 * converts special characters to their ASCII equivalents.
 */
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
