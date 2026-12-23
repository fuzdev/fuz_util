/**
 * What `fetch_value` sends, returns and caches, against a `fetch` that records its requests.
 *
 * @module
 */

import { describe, test, assert } from 'vitest';

import {
	fetch_value,
	serialize_cache,
	to_fetch_value_cache_key,
	type FetchValueCache,
	type FetchValueOptions
} from '#lib/fetch.ts';
import { RecordingLogger } from '#lib/recording_logger.ts';
import { assert_rejects } from '#lib/testing.ts';

const URL_A = 'https://fuz.dev/a';

const json = (value: unknown, init?: ResponseInit): Response =>
	new Response(JSON.stringify(value), {
		...init,
		headers: { 'content-type': 'application/json', ...(init?.headers as object) }
	});

/** Answers each request with the next of `responses`. */
const create_fetch = (...responses: Array<Response>) => {
	const requests: Array<Request> = [];
	const fetch = (async (request: Request) => {
		requests.push(request);
		const response = responses.shift();
		assert.ok(response, 'an unexpected request');
		return response;
	}) as typeof globalThis.fetch;
	return { fetch, requests };
};

/** The one request `fetch_value` makes with `options`. */
const sent = async (
	options: Omit<FetchValueOptions<any, any>, 'fetch'>,
	url: string | URL = URL_A
): Promise<Request> => {
	const { fetch, requests } = create_fetch(json(null));
	await fetch_value(url, { ...options, fetch });
	assert.strictEqual(requests.length, 1);
	return requests[0]!;
};

describe('the request', () => {
	test('is a GET that asks for JSON by default, with no body or credentials', async () => {
		const request = await sent({});
		assert.strictEqual(request.url, URL_A);
		assert.strictEqual(request.method, 'GET');
		assert.strictEqual(request.body, null);
		assert.deepStrictEqual([...request.headers], [['accept', 'application/json']]);
	});

	test('is a POST of `params` as JSON', async () => {
		const request = await sent({ params: { a: 1 } });
		assert.strictEqual(request.method, 'POST');
		assert.strictEqual(request.headers.get('content-type'), 'application/json');
		assert.deepStrictEqual(await request.json(), { a: 1 });
	});

	test('sends `{}` for another method with no `params`', async () => {
		const request = await sent({ request: { method: 'DELETE' } });
		assert.strictEqual(await request.text(), '{}');
	});

	test('reads the method in any case', async () => {
		const get = await sent({ request: { method: 'get' }, params: { a: 1 } });
		assert.strictEqual(get.method, 'GET');
		assert.strictEqual(get.body, null);
		assert.strictEqual((await sent({ request: { method: 'patch' } })).method, 'PATCH');
	});

	test("prefers `request`'s body, and its headers to the defaults and the token", async () => {
		const request = await sent({
			params: { a: 1 },
			token: 'secret',
			request: {
				body: 'text',
				headers: { accept: 'text/plain', 'content-type': 'text/plain', authorization: 'Basic x' }
			}
		});
		assert.strictEqual(await request.text(), 'text');
		assert.strictEqual(request.headers.get('accept'), 'text/plain');
		assert.strictEqual(request.headers.get('content-type'), 'text/plain');
		assert.strictEqual(request.headers.get('authorization'), 'Basic x');
	});

	test('leaves the content type of a form to `Request`', async () => {
		const form = new FormData();
		form.set('a', '1');
		const multipart = await sent({ request: { method: 'POST', body: form } });
		assert.match(multipart.headers.get('content-type')!, /^multipart\/form-data; boundary=/);
		assert.strictEqual((await multipart.formData()).get('a'), '1');
		const encoded = await sent({
			request: { method: 'POST', body: new URLSearchParams({ a: '1' }) }
		});
		assert.match(encoded.headers.get('content-type')!, /^application\/x-www-form-urlencoded/);
	});

	test('sends `token` as a bearer token', async () => {
		const request = await sent({ token: 'secret' });
		assert.strictEqual(request.headers.get('authorization'), 'Bearer secret');
	});

	test("sends GitHub's API its own accept header and version", async () => {
		const { headers } = await sent({}, new URL('https://api.github.com/repos'));
		assert.strictEqual(headers.get('accept'), 'application/vnd.github+json');
		assert.strictEqual(headers.get('x-github-api-version'), '2022-11-28');
		const pinned = await sent(
			{ request: { headers: { 'x-github-api-version': '2026-01-01' } } },
			'https://api.github.com/repos'
		);
		assert.strictEqual(pinned.headers.get('x-github-api-version'), '2026-01-01');
	});
});

describe('the response', () => {
	const answer = (response: Response, options?: Partial<FetchValueOptions<any, any>>) =>
		fetch_value(URL_A, { ...options, fetch: create_fetch(response).fetch });

	test('is parsed JSON with its headers', async () => {
		const result = await answer(json({ n: 1 }, { headers: { 'x-a': 'b' } }), {
			parse: (v) => v.n + 1
		});
		assert.ok(result.ok);
		assert.strictEqual(result.value, 2);
		assert.strictEqual(result.headers.get('x-a'), 'b');
	});

	test('is text for another content type', async () => {
		const result = await answer(new Response('hi', { headers: { 'content-type': 'text/plain' } }));
		assert.ok(result.ok);
		assert.strictEqual(result.value, 'hi');
	});

	const JSON_TYPE = { 'content-type': 'application/json' };
	const empty_cases: Array<[label: string, method: string, response: Response]> = [
		['a 204', 'DELETE', new Response(null, { status: 204 })],
		['a 205', 'POST', new Response(null, { status: 205 })],
		['a HEAD', 'HEAD', new Response(null, { headers: JSON_TYPE })]
	];
	test.each(empty_cases)('is `undefined` for %s', async (_label, method, response) => {
		const result = await answer(response, { request: { method } });
		assert.ok(result.ok);
		assert.strictEqual(result.value, undefined);
	});

	test('is a failed result when the status is not ok', async () => {
		const result = await answer(json({}, { status: 404, statusText: 'Not Found' }));
		assert.deepStrictEqual(result, { ok: false, status: 404, message: 'Not Found' });
	});

	test('throws on a 429, and on a 304 with nothing cached', async () => {
		await assert_rejects(() => answer(new Response(null, { status: 429 })), /ratelimited/);
		await assert_rejects(() => answer(new Response(null, { status: 304 })), /304/);
	});
});

describe('the cache', () => {
	const validators: Array<[response_header: string, value: string, request_header: string]> = [
		['etag', '"v1"', 'if-none-match'],
		['last-modified', 'Tue, 01 Dec 2026 00:00:00 GMT', 'if-modified-since']
	];
	test.each(validators)('revalidates by %s', async (response_header, value, request_header) => {
		const cache: FetchValueCache = new Map();
		const { fetch, requests } = create_fetch(
			json('first', { headers: { [response_header]: value } }),
			new Response(null, { status: 304 })
		);
		const options = { cache, fetch, parse: (v: string) => v + '!' };
		await fetch_value(URL_A, options);
		const second = await fetch_value(URL_A, options);

		assert.strictEqual(requests[0]!.headers.get(request_header), null);
		assert.strictEqual(requests[1]!.headers.get(request_header), value);
		assert.ok(second.ok);
		assert.strictEqual(second.value, 'first!'); // parsed once
		assert.deepStrictEqual([...second.headers], [[response_header, value]]);
	});

	test('prefers an etag to a last-modified', async () => {
		const cache: FetchValueCache = new Map();
		const headers = { etag: '"v1"', 'last-modified': 'Tue, 01 Dec 2026 00:00:00 GMT' };
		const { fetch, requests } = create_fetch(json(1, { headers }), json(2));
		await fetch_value(URL_A, { cache, fetch });
		const second = await fetch_value(URL_A, { cache, fetch });
		assert.strictEqual(requests[1]!.headers.get('if-none-match'), '"v1"');
		assert.strictEqual(requests[1]!.headers.get('if-modified-since'), null);
		assert.ok(second.ok);
		assert.strictEqual(second.value, 2); // the server had a newer one
	});

	test('returns early without a request only when asked, and by URL, method and params', async () => {
		const cache: FetchValueCache = new Map();
		const { fetch, requests } = create_fetch(json('a'), json('b'), json('c'));
		const options = { cache, fetch, return_early_from_cache: true };
		const value_of = async (params?: unknown, url = URL_A): Promise<unknown> => {
			const result = await fetch_value(url, { ...options, params });
			assert.ok(result.ok);
			return result.value;
		};
		assert.strictEqual(await value_of(), 'a');
		assert.strictEqual(await value_of(), 'a');
		assert.strictEqual(await value_of({ n: 1 }), 'b');
		assert.strictEqual(await value_of({ n: 1 }), 'b');
		assert.strictEqual(await value_of(undefined, 'https://fuz.dev/b'), 'c');
		assert.strictEqual(requests.length, 3);
	});

	test('never answers a request with what other credentials or headers got', async () => {
		const cache: FetchValueCache = new Map();
		const requests: Array<Omit<FetchValueOptions<any>, 'fetch'>> = [
			{},
			{ token: 'a' },
			{ token: 'b' },
			{ request: { headers: { 'x-api-key': 'a' } } },
			{ request: { headers: { 'x-api-key': 'b' } } },
			{ request: { headers: { accept: 'text/plain' } } }
		];
		const { fetch } = create_fetch(...requests.map((_, i) => json(i)));
		for (let pass = 0; pass < 2; pass++) {
			for (const [i, options] of requests.entries()) {
				const result = await fetch_value(URL_A, {
					...options,
					cache,
					fetch,
					return_early_from_cache: true
				});
				assert.ok(result.ok);
				assert.strictEqual(result.value, i);
			}
		}
		assert.strictEqual(cache.size, requests.length);
	});

	test('takes a token and the header it makes for the same request, and saves neither', async () => {
		const cache: FetchValueCache = new Map();
		const { fetch } = create_fetch(json(1));
		const options = { cache, fetch, return_early_from_cache: true };
		await fetch_value(URL_A, { ...options, token: 'secret' });
		const second = await fetch_value(URL_A, {
			...options,
			request: { headers: { Authorization: 'Bearer secret' } }
		});
		assert.ok(second.ok);
		assert.strictEqual(second.value, 1);
		assert.notInclude(serialize_cache(cache), 'secret');
	});

	test('keys a request with no headers or token by its method, URL and params alone', async () => {
		assert.strictEqual(await to_fetch_value_cache_key(URL_A, undefined, 'GET'), `GET::${URL_A}`);
		assert.strictEqual(
			await to_fetch_value_cache_key(URL_A, { b: 1, a: 2 }, 'POST', new Headers()),
			`POST::${URL_A}::{"a":2,"b":1}`
		);
	});

	test('keeps no failed response', async () => {
		const cache: FetchValueCache = new Map();
		const { fetch } = create_fetch(json({}, { status: 500 }));
		await fetch_value(URL_A, { cache, fetch });
		assert.strictEqual(cache.size, 0);
	});
});

test('the log never has the token or a key in a header', async () => {
	const log = new RecordingLogger();
	const { fetch } = create_fetch(json(1, { headers: { 'x-ratelimit-remaining': '7' } }));
	await fetch_value(URL_A, {
		token: 'secret',
		request: { headers: { 'x-api-key': 'secret' } },
		log,
		fetch
	});
	const lines = log.records.map((r) => JSON.stringify(r.args));
	assert.ok(lines.some((line) => line.includes('[REDACTED]')));
	assert.ok(lines.some((line) => line.includes('ratelimit 7')));
	assert.ok(!lines.some((line) => line.includes('secret')));
});
