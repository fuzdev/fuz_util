import { test, assert } from 'vitest';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
	posix_basename,
	posix_dirname,
	posix_extname,
	posix_join,
	posix_normalize,
	posix_relative,
	posix_resolve,
	to_file_path,
	to_file_url
} from '#lib/path.ts';

/*

The `posix_*` functions and `to_file_url` against `node:path`'s POSIX functions and
`node:url`'s `pathToFileURL`, whose readings they reproduce: hand-picked edges, then a generated
corpus where every mismatch is listed.

*/

const PATHS: ReadonlyArray<string> = [
	'',
	'.',
	'./',
	'..',
	'../',
	'/',
	'//',
	'///',
	'///a//b',
	'//a',
	'/..',
	'/../a',
	'/a/../..',
	'/a',
	'/a/',
	'/a//',
	'/a/b',
	'/a/b/',
	'/a/b//',
	'a',
	'a/',
	'a/.',
	'a/..',
	'a/../',
	'a/../..',
	'a/../../b/',
	'./a/./b/',
	'../../a',
	'a/b/../../../c',
	'/home/u/dev/proj/.cache/deploy',
	'/srv/p/./x/../y/',
	'..foo/bar',
	'a/..foo/...',
	'..a',
	'...',
	'.a.b',
	'a.',
	'a..',
	'a.b/',
	'a.b//',
	'/x/a.b.c',
	'/x/.a',
	'/a\0b',
	'/\uD800/x',
	'/�'
];

const SUFFIXES: ReadonlyArray<string> = [
	'',
	'a',
	'b',
	'.b',
	'a.b',
	'.',
	'..',
	'/',
	'a/',
	'/a',
	'xa',
	'xab',
	'x.a.b',
	'a.b/',
	'.ts'
];

// the generated corpus: one to three segments, every gap one or two slashes,
// and a leading and a trailing run of zero to two slashes
const SEGMENTS: ReadonlyArray<string> = ['', '.', '..', 'a', '.a', 'a.', 'a.b', '...'];
const SEPARATORS: ReadonlyArray<string> = ['/', '//'];
const ENDS: ReadonlyArray<string> = ['', '/', '//'];
const SEGMENT_COUNT_MAX = 3;

const generate_corpus = (
	segments: ReadonlyArray<string>,
	segment_count_max: number
): Array<string> => {
	const bodies: Array<string> = [];
	let layer: Array<string> = [...segments];
	for (let count = 1; count <= segment_count_max; count++) {
		bodies.push(...layer);
		if (count < segment_count_max) {
			layer = layer.flatMap((body) =>
				SEPARATORS.flatMap((separator) => segments.map((segment) => body + separator + segment))
			);
		}
	}
	const paths: Array<string> = [];
	for (const lead of ENDS) {
		for (const body of bodies) {
			for (const trail of ENDS) paths.push(lead + body + trail);
		}
	}
	return paths;
};

const corpus_raw_size = (segment_count: number, segment_count_max: number): number => {
	let total = 0;
	for (let count = 1; count <= segment_count_max; count++) {
		total += segment_count ** count * SEPARATORS.length ** (count - 1);
	}
	return total * ENDS.length ** 2;
};

const CORPUS_RAW = generate_corpus(SEGMENTS, SEGMENT_COUNT_MAX);
const CORPUS: ReadonlyArray<string> = [...new Set(CORPUS_RAW)];
const CORPUS_SMALL: ReadonlyArray<string> = [...new Set(generate_corpus(SEGMENTS, 2))];
const CORPUS_ABSOLUTE_SMALL = CORPUS_SMALL.filter((path) => path.startsWith('/'));

const differ = <T extends ReadonlyArray<string>>(
	inputs: Iterable<T>,
	ours: (...args: T) => string,
	theirs: (...args: T) => string
): Array<{ input: T; ours: string; theirs: string }> => {
	const mismatches: Array<{ input: T; ours: string; theirs: string }> = [];
	for (const input of inputs) {
		const a = ours(...input);
		const b = theirs(...input);
		if (a !== b) mismatches.push({ input, ours: a, theirs: b });
	}
	return mismatches;
};

const singles = (paths: ReadonlyArray<string>): Array<[string]> => paths.map((p) => [p]);

function* pairs(
	left: ReadonlyArray<string>,
	right: ReadonlyArray<string>
): Generator<[string, string]> {
	for (const a of left) {
		for (const b of right) yield [a, b];
	}
}

test('the generated corpus enumerates every shape, none repeated', () => {
	assert.strictEqual(CORPUS_RAW.length, corpus_raw_size(SEGMENTS.length, SEGMENT_COUNT_MAX));
	// without the empty segment, whose neighbors' slashes merge into a longer run, every
	// generated shape spells a distinct path, so the generator never cycles back
	const nonempty_segments = SEGMENTS.filter((segment) => segment !== '');
	const nonempty = generate_corpus(nonempty_segments, SEGMENT_COUNT_MAX);
	assert.strictEqual(nonempty.length, corpus_raw_size(nonempty_segments.length, SEGMENT_COUNT_MAX));
	assert.strictEqual(new Set(nonempty).size, nonempty.length);
	const corpus = new Set(CORPUS);
	for (const path of nonempty) assert.ok(corpus.has(path), path);
});

test('posix_normalize reads every path as posix.normalize does', () => {
	for (const path of PATHS) assert.strictEqual(posix_normalize(path), posix.normalize(path), path);
	assert.deepEqual(differ(singles(CORPUS), posix_normalize, posix.normalize), []);
});

test('posix_dirname reads every path as posix.dirname does', () => {
	for (const path of PATHS) assert.strictEqual(posix_dirname(path), posix.dirname(path), path);
	assert.deepEqual(differ(singles(CORPUS), posix_dirname, posix.dirname), []);
});

test('posix_basename reads every path as posix.basename does', () => {
	for (const path of PATHS) assert.strictEqual(posix_basename(path), posix.basename(path), path);
	assert.deepEqual(differ(singles(CORPUS), posix_basename, posix.basename), []);
});

test('posix_basename drops a suffix as posix.basename does', () => {
	const cases: ReadonlyArray<readonly [string, string, string]> = [
		['/a/b.ts', '.ts', 'b'],
		['/a/b.ts/', '.ts', 'b'],
		['b.ts//', 's', 'b.t'],
		['/a/b', 'b', 'b'],
		['.ts', '.ts', ''],
		['/a/.ts', '.ts', '.ts'],
		['a', 'a', ''],
		['/a', '/a', ''],
		['aa', 'a', 'a'],
		['/a/b', 'xb', 'b'],
		['/ab/', 'xab', 'ab/'],
		['//', '/', '//'],
		['a', 'ab', 'a'],
		['a.b', '', 'a.b'],
		['a.b', 'c', 'a.b']
	];
	for (const [path, suffix, expected] of cases) {
		assert.strictEqual(posix_basename(path, suffix), expected, `${path} ${suffix}`);
		assert.strictEqual(posix.basename(path, suffix), expected, `${path} ${suffix} (node)`);
	}
	assert.deepEqual(differ(pairs(PATHS, SUFFIXES), posix_basename, posix.basename), []);
	assert.deepEqual(differ(pairs(CORPUS, SUFFIXES), posix_basename, posix.basename), []);
	assert.deepEqual(differ(pairs(CORPUS_SMALL, CORPUS_SMALL), posix_basename, posix.basename), []);
});

test('posix_extname reads every path as posix.extname does', () => {
	for (const path of PATHS) assert.strictEqual(posix_extname(path), posix.extname(path), path);
	assert.deepEqual(differ(singles(CORPUS), posix_extname, posix.extname), []);
});

// it joins every pair of a corpus, seconds of work that a busy machine stretches past the default limit
test('posix_join joins as posix.join does, an empty part dropped', { timeout: 30_000 }, () => {
	const parts: ReadonlyArray<ReadonlyArray<string>> = [
		[],
		[''],
		['', ''],
		['/a', 'b'],
		['/a/', 'b/'],
		['/', 'b'],
		['/a', ''],
		['/a', '..'],
		['/a/b', '../../..'],
		['a', '', 'b'],
		['a/', '/b/'],
		...PATHS.map((path) => ['/srv/p', path])
	];
	for (const list of parts) {
		assert.strictEqual(posix_join(...list), posix.join(...list), list.join(' , '));
	}
	assert.deepEqual(differ(pairs(CORPUS_SMALL, CORPUS_SMALL), posix_join, posix.join), []);
});

test('posix_resolve resolves against an absolute base as posix.resolve does', () => {
	for (const base of ['/', '//', '/srv/p', '/srv/p/', '/srv//p/.', '/srv/p/..']) {
		for (const path of PATHS) {
			assert.strictEqual(posix_resolve(base, path), posix.resolve(base, path), `${base} ${path}`);
		}
	}
	assert.deepEqual(
		differ(pairs(CORPUS_ABSOLUTE_SMALL, CORPUS_SMALL), posix_resolve, posix.resolve),
		[]
	);
});

test('posix_resolve refuses a relative base, which posix.resolve reads against the cwd', () => {
	for (const base of ['', '.', 'srv/p']) {
		assert.throws(() => posix_resolve(base, 'a'), TypeError, 'absolute base');
	}
});

test('posix_relative relates absolute paths as posix.relative does', () => {
	const absolute = PATHS.filter((path) => path.startsWith('/'));
	for (const from of absolute) {
		for (const to of absolute) {
			assert.strictEqual(posix_relative(from, to), posix.relative(from, to), `${from} ${to}`);
		}
	}
	assert.deepEqual(
		differ(pairs(CORPUS_ABSOLUTE_SMALL, CORPUS_ABSOLUTE_SMALL), posix_relative, posix.relative),
		[]
	);
});

test('posix_relative refuses a relative path, which posix.relative reads against the cwd', () => {
	for (const [from, to] of [
		['a', '/b'],
		['/a', 'b'],
		['', '/b']
	] as const) {
		assert.throws(() => posix_relative(from, to), TypeError, 'absolute paths');
	}
});

test('to_file_url writes the URL of an absolute path as pathToFileURL does', () => {
	const paths = PATHS.filter((path) => path.startsWith('/'));
	// every character of the first two Unicode blocks beyond ASCII, and the shapes around them
	for (let code = 0; code < 0x800; code++) {
		const char = String.fromCharCode(code);
		if (char !== '/') paths.push(`/a${char}b`, `/${char}/`, `/a/${char}${char}.ts`);
	}
	paths.push('/a\u{1f600}b', '/a\ud800b', '/a\udc00', '/a b/../c%20d#e?f/');
	paths.push(...CORPUS.filter((path) => path.startsWith('/')));
	for (const path of paths) {
		assert.strictEqual(to_file_url(path), pathToFileURL(path).href, JSON.stringify(path));
	}
});

test('to_file_path reads back what to_file_url writes', () => {
	for (const path of ['/', '/a/b.ts', '/a b/c%20d#e?f/', '/a\u{1f600}b', '/x/../y/./z']) {
		const resolved = posix_resolve('/', path) + (path !== '/' && path.endsWith('/') ? '/' : '');
		assert.strictEqual(to_file_path(new URL(to_file_url(path))), resolved, path);
	}
});

test('to_file_url refuses a relative path, which pathToFileURL reads against the cwd', () => {
	assert.throws(() => to_file_url('a/b.ts'), TypeError);
	assert.throws(() => to_file_url(''), TypeError);
});
