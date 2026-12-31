import { inspect } from 'node:util';
import { runInNewContext } from 'node:vm';
import { test, assert, describe, onTestFinished } from 'vitest';
import { SchemaError } from '@fuzdev/fuz_schema/schema.ts';

import {
	deserialize_cache,
	fetch_value,
	serialize_cache,
	to_fetch_value_cache_key,
	type FetchValueCache,
	type FetchValueCacheItem,
	type FetchValueOptions
} from '#lib/fetch.ts';
import { hash_sha256 } from '#lib/hash.ts';
import { Logger, type LogLevel } from '#lib/log.ts';
import { assert_rejects } from '#lib/testing.ts';

const item: FetchValueCacheItem = {
	key: 'POST::https://fuz.dev/::{"a":1}',
	url: 'https://fuz.dev/',
	params: { a: 1 },
	value: { b: [2] },
	etag: 'abc',
	last_modified: null
};

const echo_url = 'https://fuz.dev/echo';

/** Answers with the text it was sent, under one `etag`, or a 304 when the request names that `etag`. */
const fetch_echo: typeof globalThis.fetch = async (input, init) => {
	const req = new Request(input, init);
	if (req.headers.get('if-none-match') === '"echo"') return new Response(null, { status: 304 });
	return Response.json(await req.text(), { headers: { etag: '"echo"' } });
};

test.each([true, false])(
	'each `request.body` gets its own response with a `cache`, `return_early_from_cache: %s`',
	async (return_early_from_cache) => {
		const cache: FetchValueCache = new Map();
		const post = async (body?: BodyInit, params?: { a: number }) => {
			const fetched = await fetch_value(echo_url, {
				request: { method: 'POST', body },
				params,
				cache,
				return_early_from_cache,
				fetch: fetch_echo
			});
			assert.ok(fetched.ok);
			return fetched.value;
		};
		assert.strictEqual(await post('A'), 'A');
		assert.strictEqual(await post('B'), 'B');
		assert.strictEqual(await post(''), '');
		assert.strictEqual(await post(new Blob(['C'])), 'C');
		assert.strictEqual(await post('E', { a: 1 }), 'E');
		assert.strictEqual(await post('F', { a: 1 }), 'F');
		assert.strictEqual(cache.size, 0);

		// the entry of a call without a body isn't read or replaced by one with a body
		assert.strictEqual(await post(), '{}');
		assert.strictEqual(await post('D'), 'D');
		assert.deepEqual(
			Array.from(cache.values(), (cached) => cached.value),
			['{}']
		);
	}
);

test('`params` are answered from `cache` by their own entry', async () => {
	const cache: FetchValueCache = new Map();
	let count = 0;
	const post = async (params: { a: number }) => {
		const fetched = await fetch_value<string, { a: number }>(echo_url, {
			params,
			cache,
			return_early_from_cache: true,
			fetch: (input, init) => {
				count++;
				return fetch_echo(input, init);
			}
		});
		assert.ok(fetched.ok);
		return fetched.value;
	};
	assert.strictEqual(await post({ a: 1 }), '{"a":1}');
	assert.strictEqual(await post({ a: 2 }), '{"a":2}');
	assert.strictEqual(await post({ a: 1 }), '{"a":1}');
	assert.strictEqual(count, 2);
});

/**
 * Calls that share a `cache`, with the requests they sent. A call resolves to its value, or to the
 * status of a failed response.
 *
 * @param respond - gets the request and how many were sent, itself included
 */
const create_calls = (respond: (req: Request, count: number) => Response) => {
	const cache: FetchValueCache = new Map();
	const requests: Array<Request> = [];
	const call = async (
		options: Partial<FetchValueOptions<any, any>>,
		url = echo_url
	): Promise<any> => {
		const fetched = await fetch_value<any, any>(url, {
			cache,
			fetch: async (input) => {
				requests.push(input as Request);
				return respond(input as Request, requests.length);
			},
			...options
		});
		return fetched.ok ? fetched.value : fetched.status;
	};
	return { cache, requests, call };
};

/** Marks a response as `fetch` does one that it followed a redirect to. */
const to_redirected = (res: Response): Response =>
	Object.defineProperty(res, 'redirected', { value: true });

/** Answers with the caller's credentials, under one `last-modified`, or a 304 to any date. */
const fetch_whoami: typeof globalThis.fetch = async (input, init) => {
	const { headers } = new Request(input, init);
	if (headers.has('if-modified-since')) return new Response(null, { status: 304 });
	return Response.json(headers.get('authorization') ?? headers.get('x-api-key'), {
		headers: { 'last-modified': 'Tue, 22 Dec 2026 00:00:00 GMT' }
	});
};

const whoami_url = 'https://fuz.dev/whoami';

const create_whoami = (return_early_from_cache: boolean) => {
	const cache: FetchValueCache = new Map();
	const statuses: Array<number> = [];
	const whoami = async (token?: string, headers?: HeadersInit): Promise<string | null> => {
		const fetched = await fetch_value(whoami_url, {
			token,
			request: { headers },
			cache,
			return_early_from_cache,
			fetch: async (input, init) => {
				const res = await fetch_whoami(input, init);
				statuses.push(res.status);
				return res;
			}
		});
		assert.ok(fetched.ok);
		return fetched.value;
	};
	return { cache, statuses, whoami };
};

test.each([true, false])(
	'each `token` has its own entry in a `cache`, `return_early_from_cache: %s`',
	async (return_early_from_cache) => {
		const { cache, statuses, whoami } = create_whoami(return_early_from_cache);
		assert.strictEqual(await whoami('alice'), 'Bearer alice');
		assert.strictEqual(await whoami('bob'), 'Bearer bob');
		assert.strictEqual(await whoami(), null);
		assert.strictEqual(cache.size, 3);
		assert.deepEqual(statuses, [200, 200, 200]);

		// the second round is answered from the entries, by a 304 when it isn't early
		assert.strictEqual(await whoami('alice'), 'Bearer alice');
		assert.strictEqual(await whoami('bob'), 'Bearer bob');
		assert.strictEqual(await whoami(), null);
		assert.strictEqual(cache.size, 3);
		assert.deepEqual(statuses.slice(3), return_early_from_cache ? [] : [304, 304, 304]);
	}
);

test.each([true, false])(
	'each value of a header in the key has its own entry in a `cache`, `return_early_from_cache: %s`',
	async (return_early_from_cache) => {
		const { cache, requests, call } = create_calls((req) =>
			req.headers.has('if-none-match')
				? new Response(null, { status: 304 })
				: Response.json(JSON.stringify([...req.headers]), { headers: { etag: '"same"' } })
		);
		const variants: Array<Partial<FetchValueOptions<any>>> = [{}, { token: 't' }];
		for (const name of ['accept', 'accept-language', 'content-type', 'x-github-api-version']) {
			for (const value of ['a', 'b']) {
				variants.push({ request: { headers: { [name]: value } } });
				variants.push({ request: { headers: { [name]: value } }, token: 't' });
			}
		}
		const values = [];
		for (const variant of variants) {
			values.push(await call({ ...variant, return_early_from_cache }));
		}
		assert.strictEqual(new Set(values).size, variants.length);
		assert.strictEqual(cache.size, variants.length);

		// the second round is answered from the entries
		requests.length = 0;
		for (const [i, variant] of variants.entries()) {
			assert.strictEqual(await call({ ...variant, return_early_from_cache }), values[i]);
		}
		assert.strictEqual(requests.length, return_early_from_cache ? 0 : variants.length);
		assert.ok(requests.every((req) => req.headers.get('if-none-match') === '"same"'));
	}
);

test.each([
	'authorization',
	'cache-control',
	'cookie',
	'if-modified-since',
	'if-none-match',
	'range',
	'user-agent',
	'x-api-key'
])('a request with the header %s skips the `cache`, and the log names it', async (name) => {
	const { cache, requests, call } = create_calls((req) => Response.json(req.headers.get(name)));
	const { log, lines } = create_recording_logger();
	for (const value of ['alice', 'bob']) {
		const headers = { accept: 'application/json', [name]: value };
		const options = { request: { headers }, token: 't', return_early_from_cache: true, log };
		assert.strictEqual(await call(options), value);
	}
	assert.strictEqual(requests.length, 2);
	assert.strictEqual(cache.size, 0);
	assert.include(lines.join('\n'), `skipping the cache for the header ${name}`);
});

const option_cases: Array<[name: string, request: RequestInit]> = [
	['credentials', { credentials: 'include' }],
	['cache', { cache: 'reload' }],
	['redirect', { redirect: 'manual' }],
	['body', { method: 'POST', body: 'a' }]
];
test.each(option_cases)(
	'a request with the option %s skips the `cache` and warns',
	async (name, request) => {
		const { cache, requests, call } = create_calls((_req, count) => Response.json(count));
		const { log, lines } = create_recording_logger('warn');
		const options = { return_early_from_cache: true, log };
		await call({ ...options, request: { method: request.method } });
		assert.deepEqual(lines, []);
		assert.strictEqual(await call({ ...options, request }), 2);
		assert.strictEqual(await call({ ...options, request }), 3);
		assert.strictEqual(requests.length, 3);
		assert.strictEqual(cache.size, 1);
		assert.include(lines[0], `skipping the cache for the option ${name}`);
		assert.include(lines[0], echo_url);
	}
);

test('a `signal`, or an option that is `undefined`, leaves a request in the `cache`', async () => {
	const { requests, call } = create_calls(() => Response.json(1));
	const { signal } = new AbortController();
	for (const request of [{}, { signal }, { credentials: undefined, body: null }]) {
		await call({ request, return_early_from_cache: true });
	}
	assert.strictEqual(requests.length, 1);
});

test('headers are in the cache key by their hash, in any order and case, and none leave it as it was', async () => {
	const { cache, call } = create_calls(() => Response.json(1));
	await call({ request: { headers: new Headers() } });
	await call({ request: { headers: { Accept: 'text/a', 'accept-language': 'en::GET' } } });
	await call({
		request: { headers: { 'accept-language': 'en::GET', accept: 'text/a' } },
		return_early_from_cache: true
	});
	await call({ request: { headers: { accept: 'text/a' } }, token: 't', params: [1] });
	assert.deepEqual(Array.from(cache.keys()), [
		'GET::https://fuz.dev/echo',
		`GET::https://fuz.dev/echo::headers:${await hash_sha256('[["accept","text/a"],["accept-language","en::GET"]]')}`,
		`POST::https://fuz.dev/echo::[1]::headers:${await hash_sha256('[["accept","text/a"],["authorization","Bearer t"]]')}`
	]);
});

test('an entry whose key another URL can write answers only its own URL', async () => {
	const { cache, call } = create_calls((req) => Response.json(req.url));
	const options = { return_early_from_cache: true };
	const request = { method: 'POST' };
	const plain = await call({ ...options, request }, 'https://fuz.dev/a?q::[1]');
	const with_params = await call({ ...options, params: [1] }, 'https://fuz.dev/a?q');
	assert.strictEqual(cache.size, 1); // the two share a key
	assert.strictEqual(plain, 'https://fuz.dev/a?q::[1]');
	assert.strictEqual(with_params, 'https://fuz.dev/a?q');
});

test('a cached POST is sent again without validators', async () => {
	const { requests, call } = create_calls((req) =>
		req.headers.has('if-none-match')
			? new Response(null, { status: 412 })
			: Response.json(requests.length, { headers: { etag: '"a"' } })
	);
	assert.strictEqual(await call({ params: { a: 1 } }), 1);
	assert.strictEqual(await call({ params: { a: 1 } }), 2);
});

test.each(['GET', 'HEAD'])('a repeated %s sends the validator of its entry', async (method) => {
	const { requests, call } = create_calls((req) =>
		req.headers.has('if-none-match')
			? new Response(null, { status: 304 })
			: Response.json('old', { headers: { etag: '"1"' } })
	);
	await call({ request: { method } });
	// a HEAD has no body, so its value is `undefined`
	assert.strictEqual(await call({ request: { method } }), method === 'HEAD' ? undefined : 'old');
	assert.strictEqual(requests[1]!.headers.get('if-none-match'), '"1"');
});

test('a 304 to a request that sent no validator throws', async () => {
	const { cache, call } = create_calls((_req, count) =>
		count === 1 ? Response.json(1) : new Response(null, { status: 304 })
	);
	await call({});
	assert.strictEqual(cache.size, 1);
	await assert_rejects(() => call({}), /^unexpected 304 status/);
});

test('a method is read in any case', async () => {
	const { cache, requests, call } = create_calls((req) => Response.json(req.method));
	for (const method of ['get', 'GET', 'Head', 'post', 'POST']) {
		await call({ request: { method }, return_early_from_cache: true });
	}
	assert.strictEqual(cache.size, 3);
	await call({ request: { method: 'delete' } });
	await call({ request: { method: 'patch' } });
	assert.deepEqual(
		requests.map((req) => req.method),
		['GET', 'HEAD', 'POST', 'DELETE', 'PATCH']
	);
});

describe('which responses are stored', () => {
	test.each(['GET', 'HEAD', 'POST'])('a repeated %s is answered early', async (method) => {
		const { cache, requests, call } = create_calls(() => Response.json(1));
		await call({ request: { method }, return_early_from_cache: true });
		await call({ request: { method }, return_early_from_cache: true });
		assert.strictEqual(requests.length, 1);
		assert.strictEqual(cache.size, 1);
	});

	test.each(['PUT', 'PATCH', 'DELETE', 'OPTIONS'])(
		'the method %s skips the `cache`',
		async (method) => {
			const { cache, requests, call } = create_calls(() => Response.json(1));
			await call({ request: { method }, return_early_from_cache: true });
			await call({ request: { method }, return_early_from_cache: true });
			assert.strictEqual(requests.length, 2);
			assert.strictEqual(cache.size, 0);
		}
	);

	test.each<[header: string, value: string]>([
		['etag', '"1"'],
		['last-modified', 'Tue, 22 Dec 2026 00:00:00 GMT']
	])('a redirected response is stored without its %s', async (header, value) => {
		const { cache, requests, call } = create_calls((_req, count) =>
			to_redirected(Response.json(count, { headers: { [header]: value } }))
		);
		assert.strictEqual(await call({}), 1);
		assert.deepEqual(
			Array.from(cache.values(), (cached) => [cached.etag, cached.last_modified]),
			[[null, null]]
		);
		assert.strictEqual(await call({ return_early_from_cache: true }), 1);
		assert.strictEqual(await call({}), 2);
		assert.strictEqual(requests.length, 2);
	});

	test('a 304 from a URL that now redirects is not taken for the entry', async () => {
		const { requests, call } = create_calls((req, count) => {
			if (count === 1) return Response.json('direct', { headers: { etag: '"1"' } });
			return to_redirected(
				req.headers.has('if-none-match')
					? new Response(null, { status: 304 })
					: Response.json('target', { headers: { etag: '"1"' } })
			);
		});
		assert.strictEqual(await call({}), 'direct');
		assert.strictEqual(await call({}), 'target');
		assert.strictEqual(await call({ return_early_from_cache: true }), 'target');
		assert.strictEqual(requests.length, 3);
	});

	test('only a redirected 304 is sent again, and only once', async () => {
		for (const [status, sent] of [
			[200, 2],
			[304, 3]
		] as const) {
			const { requests, call } = create_calls((_req, count) =>
				count === 1
					? Response.json('direct', { headers: { etag: '"1"' } })
					: to_redirected(new Response(status === 304 ? null : '"target"', { status }))
			);
			await call({});
			if (status === 304) await assert_rejects(() => call({}), /^unexpected 304 status/);
			else assert.strictEqual(await call({}), '"target"');
			assert.strictEqual(requests.length, sent);
		}
	});

	test.each<[cache_control: string, stored: boolean]>([
		['no-store', false],
		['private, max-age=0,No-Store', false],
		['private="a, \\"b", no-store', false],
		['no-cache', true],
		['private, max-age=60', true],
		['x-no-store, no-store-ish', true]
	])('`cache-control: %s` is stored: %s', async (cache_control, stored) => {
		const { cache, call } = create_calls(() =>
			Response.json(1, { headers: { 'cache-control': cache_control } })
		);
		assert.strictEqual(await call({}), 1);
		assert.strictEqual(cache.size, stored ? 1 : 0);
	});

	test.each([200, 304])('a %s with `no-store` removes the entry', async (status) => {
		const { cache, call } = create_calls((_req, count) => {
			if (count === 1) return Response.json('old', { headers: { etag: '"1"' } });
			const headers = { 'cache-control': 'no-store' };
			return status === 304
				? new Response(null, { status, headers })
				: Response.json('new', { headers });
		});
		await call({});
		assert.strictEqual(cache.size, 1);
		assert.strictEqual(await call({}), status === 304 ? 'old' : 'new');
		assert.strictEqual(cache.size, 0);
	});

	test.each<[status: number, stored: boolean]>([
		[200, true],
		[201, false],
		[202, false],
		[203, true],
		[206, false]
	])('a %s is stored: %s, and replaces or removes an older entry', async (status, stored) => {
		const { cache, call } = create_calls((_req, count) =>
			count === 1 ? Response.json('old') : Response.json('new', { status })
		);
		await call({});
		assert.strictEqual(await call({}), 'new');
		assert.deepEqual(
			Array.from(cache.values(), (cached) => cached.value),
			stored ? ['new'] : []
		);
	});

	test('a body that cannot be read removes the entry only when its response is not stored', async () => {
		for (const [status, size] of [
			[201, 0],
			[200, 1]
		] as const) {
			const { cache, call } = create_calls((_req, count) =>
				count === 1 ? Response.json('old') : new Response(null, { status })
			);
			await call({});
			await assert_rejects(() => call({}), /^invalid JSON in the 20[01] response/);
			assert.strictEqual(cache.size, size);
		}
	});

	test('a failed response leaves the entry', async () => {
		const { cache, call } = create_calls((_req, count) =>
			count === 1 ? Response.json('old') : new Response(null, { status: 500 })
		);
		await call({});
		assert.strictEqual(await call({}), 500);
		assert.strictEqual(cache.size, 1);
		assert.strictEqual(await call({ return_early_from_cache: true }), 'old');
	});
});

test('the cache key of a call without a `token` is its method, URL, and `params`', async () => {
	const cache: FetchValueCache = new Map();
	const options = { cache, fetch: fetch_echo };
	await fetch_value(echo_url, options);
	await fetch_value(echo_url, { ...options, token: '' });
	await fetch_value(echo_url, { ...options, params: { b: 1, a: 2 } });
	assert.deepEqual(Array.from(cache.keys()), [
		'GET::https://fuz.dev/echo',
		'POST::https://fuz.dev/echo::{"a":2,"b":1}'
	]);
});

test('a `token` is in the cache only as its SHA-256', async () => {
	const cache: FetchValueCache = new Map();
	const token = 'TOKEN_SECRET';
	await fetch_value(echo_url, { token, cache, fetch: fetch_echo });
	assert.deepEqual(Array.from(cache.keys()), [
		`GET::https://fuz.dev/echo::headers:${await hash_sha256(`[["authorization","Bearer ${token}"]]`)}`
	]);
	assert.notInclude(serialize_cache(cache), token);
});

test('a `url` or `params` changed right after the call changes neither the request nor its key', async () => {
	const cache: FetchValueCache = new Map();
	const url = new URL('https://fuz.dev/echo?page=1');
	const params = { page: 1 };
	const requested: Array<string> = [];
	const promise = fetch_value(url, {
		params,
		token: 'a',
		cache,
		fetch: (input, init) => {
			requested.push((input as Request).url);
			return fetch_echo(input, init);
		}
	});
	url.searchParams.set('page', '2');
	params.page = 2;
	const fetched = await promise;
	assert.ok(fetched.ok);
	assert.strictEqual(fetched.value, '{"page":1}');
	assert.deepEqual(requested, ['https://fuz.dev/echo?page=1']);
	assert.ok(
		Array.from(cache.keys())[0]!.startsWith('POST::https://fuz.dev/echo?page=1::{"page":1}::')
	);
});

const secret_url = 'https://fuz.dev/login?api_key=SECRET_QUERY#SECRET_HASH';

/** A logger that keeps every line as Node's console would print it, at any depth. */
const create_recording_logger = (
	level: LogLevel = 'debug'
): { log: Logger; lines: Array<string> } => {
	const lines: Array<string> = [];
	const record = (...args: Array<unknown>): void => {
		lines.push(args.map((a) => inspect(a, { depth: Infinity })).join(' '));
	};
	return {
		log: new Logger('test', {
			level,
			colors: false,
			console: { error: record, warn: record, log: record }
		}),
		lines
	};
};

test('`fetch_value` logs no secret of a request, a response, or a cached value', async () => {
	const { log, lines } = create_recording_logger();
	const cache: FetchValueCache = new Map();
	const headers = {
		'content-type': 'application/json',
		'last-modified': 'Tue, 22 Dec 2026 00:00:00 GMT',
		location: 'https://fuz.dev/?code=SECRET_LOCATION',
		'set-cookie': 'session=SECRET_SET_COOKIE'
	};
	const fetch: typeof globalThis.fetch = async (input, init) =>
		new Request(input, init).headers.has('if-modified-since')
			? new Response(null, { status: 304, headers })
			: Response.json({ access_token: 'SECRET_VALUE' }, { headers });
	const cached_options = {
		token: 'SECRET_TOKEN',
		params: { p: 'SECRET_PARAM' },
		cache,
		log,
		fetch
	};
	await fetch_value(secret_url, cached_options);
	await fetch_value(secret_url, cached_options); // a 304
	await fetch_value(new URL(secret_url), { ...cached_options, return_early_from_cache: true });
	await fetch_value(secret_url, {
		request: {
			headers: {
				authorization: 'Basic SECRET_AUTHORIZATION',
				cookie: 'session=SECRET_COOKIE',
				'x-api-key': 'SECRET_API_KEY'
			}
		},
		log,
		fetch
	});
	const logged = lines.join('\n');
	assert.deepEqual(logged.match(/SECRET_\w+/g), null);
	// what is left still says which request it was, and which headers went each way
	assert.include(logged, 'https://fuz.dev/login');
	assert.include(logged, "'x-api-key': '[REDACTED]'");
	assert.include(logged, "'set-cookie': '[REDACTED]'");
	assert.include(logged, "accept: 'application/json'");
	assert.include(logged, "'last-modified': 'Tue, 22 Dec 2026 00:00:00 GMT'");
});

const throw_cases: Array<
	[label: string, url: string, options: Partial<FetchValueOptions<any>>, expected: RegExp]
> = [
	[
		'a 429',
		secret_url,
		{ fetch: async () => new Response(null, { status: 429 }) },
		/^ratelimited exceeded fetching url https:\/\/fuz\.dev\/login$/
	],
	[
		'a body that is not JSON',
		secret_url,
		{
			fetch: async () => new Response('SECRET_BODY', { headers: { 'content-type': 'text/json' } })
		},
		/^invalid JSON in the 200 response fetching url https:\/\/fuz\.dev\/login$/
	],
	[
		'credentials in the URL',
		'https://user:SECRET_PASSWORD@fuz.dev/login?api_key=SECRET_QUERY',
		{},
		/^url includes credentials: https:\/\/fuz\.dev\/login$/
	],
	[
		'a username alone in the URL',
		'https://SECRET_USER@fuz.dev/login',
		{},
		/^url includes credentials: https:\/\/fuz\.dev\/login$/
	],
	['an invalid URL', '/login?api_key=SECRET_QUERY#SECRET_HASH', {}, /^invalid url: \/login$/],
	[
		'an invalid URL with credentials',
		'https://user:SECRET_PASSWORD@fuz.dev:99999/login?api_key=SECRET_QUERY',
		{},
		/^invalid url$/
	],
	[
		'a body that is not JSON, by an error of another realm',
		secret_url,
		{
			fetch: async () =>
				Object.assign(new Response(), {
					json: async () => runInNewContext('JSON.parse("SECRET_BODY")')
				})
		},
		/^invalid JSON in the 200 response/
	],
	[
		'an invalid `token`',
		secret_url,
		{ token: 'SECRET\nTOKEN' },
		/^token is not a valid header value$/
	],
	[
		'an invalid header',
		secret_url,
		{ request: { headers: { cookie: 'SECRET\nCOOKIE' } } },
		/^request\.headers has an invalid name or value$/
	]
];
test.each(throw_cases)(
	'`fetch_value` throws no secret on %s',
	async (_label, url, options, expected) => {
		const error = await assert_rejects(() => fetch_value(url, { fetch: fetch_echo, ...options }));
		assert.notInclude(inspect(error, { depth: Infinity }), 'SECRET');
		assert.match(error.message, expected);
	}
);

test('an abort while the body is read is thrown as it is', async () => {
	const aborted = new DOMException('aborted', 'AbortError');
	const error = await assert_rejects(() =>
		fetch_value(echo_url, {
			fetch: async () => Object.assign(new Response(), { json: () => Promise.reject(aborted) })
		})
	);
	assert.strictEqual(error, aborted);
});

test('a missing `Headers` is not reported as an invalid header', async () => {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Headers')!;
	onTestFinished(() => {
		Object.defineProperty(globalThis, 'Headers', descriptor);
	});
	Reflect.deleteProperty(globalThis, 'Headers');
	await assert_rejects(
		() => fetch_value(echo_url, { fetch: fetch_echo }),
		/^Headers is not defined$/
	);
});

test('a cache survives `serialize_cache` and `deserialize_cache`', () => {
	const cache: FetchValueCache = new Map([[item.key, item]]);
	const deserialized = deserialize_cache(serialize_cache(cache));
	assert.deepEqual(deserialized, cache);
});

test('a GET without params survives `serialize_cache` and `deserialize_cache`', async () => {
	const url = 'https://api.github.com/repos/fuzdev/fuz_util/pulls';
	const key = await to_fetch_value_cache_key(url, undefined, 'GET');
	const get_item: FetchValueCacheItem = {
		key,
		url,
		params: undefined,
		value: [{ number: 1 }],
		etag: 'W/"abc"',
		last_modified: null
	};
	const deserialized = deserialize_cache(serialize_cache(new Map([[key, get_item]])));
	assert.deepEqual([...deserialized.keys()], [key]);
	const loaded = deserialized.get(key)!;
	assert.ok(!('params' in loaded)); // `JSON.stringify` drops the `undefined`
	assert.deepEqual(loaded.value, get_item.value);
});

test('an item whose `value` is `undefined` survives `serialize_cache` and `deserialize_cache`', () => {
	const cache: FetchValueCache = new Map([[item.key, { ...item, value: undefined }]]);
	const loaded = deserialize_cache(serialize_cache(cache)).get(item.key)!;
	assert.ok(!('value' in loaded)); // `JSON.stringify` drops the `undefined`
});

test('`deserialize_cache` loads a cache written by GETs, whose items have no `params` key', () => {
	const serialized = `[
	[
		"GET::https://api.github.com/repos/fuzdev/fuz_app/commits/main/check-runs",
		{
			"key": "GET::https://api.github.com/repos/fuzdev/fuz_app/commits/main/check-runs",
			"url": "https://api.github.com/repos/fuzdev/fuz_app/commits/main/check-runs",
			"value": {"status": "completed", "conclusion": "success"},
			"etag": "W/\\"2206d35a\\"",
			"last_modified": null
		}
	],
	[
		"GET::https://api.github.com/repos/fuzdev/fuz_app/pulls",
		{
			"key": "GET::https://api.github.com/repos/fuzdev/fuz_app/pulls",
			"url": "https://api.github.com/repos/fuzdev/fuz_app/pulls",
			"value": [],
			"etag": "W/\\"4f53cda1\\"",
			"last_modified": null
		}
	]
]`;
	const cache = deserialize_cache(serialized);
	assert.strictEqual(cache.size, 2);
	assert.deepEqual(cache.get('GET::https://api.github.com/repos/fuzdev/fuz_app/pulls')?.value, []);
});

test('`deserialize_cache` drops unknown keys of an item', () => {
	const deserialized = deserialize_cache(JSON.stringify([[item.key, { ...item, extra: 1 }]]));
	assert.deepEqual(deserialized.get(item.key), item);
});

test('`deserialize_cache` throws on an invalid key or item', () => {
	for (const entry of [
		[1, item],
		[item.key, { ...item, etag: 1 }],
		[item.key, { ...item, url: undefined }]
	]) {
		assert.throws(() => deserialize_cache(JSON.stringify([entry])), SchemaError);
	}
});

test('`deserialize_cache` names the cache key of an invalid item', () => {
	const serialized = JSON.stringify([
		['a', { ...item, key: 'a' }],
		['b', { ...item, key: 'b', etag: 1 }]
	]);
	let error;
	try {
		deserialize_cache(serialized);
	} catch (err) {
		error = err;
	}
	assert.ok(error instanceof SchemaError);
	assert.deepEqual(error.issues[0]!.path, ['b', 'etag']);
	assert.strictEqual(error.message, 'b.etag: expected string, received number');
});

test('`deserialize_cache` names the index of an entry whose key is invalid', () => {
	const serialized = JSON.stringify([
		['a', { ...item, key: 'a' }],
		[1, item]
	]);
	let error;
	try {
		deserialize_cache(serialized);
	} catch (err) {
		error = err;
	}
	assert.ok(error instanceof SchemaError);
	assert.deepEqual(error.issues[0]!.path, [1]);
});

test('`deserialize_cache` throws a `SyntaxError` on text that is not JSON', () => {
	assert.throws(() => deserialize_cache(''), SyntaxError);
});

const invalid_caches: Array<[message: string, serialized: string]> = [
	['expected array, received object', '{}'],
	['expected array, received number', '5'],
	['expected array, received null', 'null'],
	['expected array, received string', '""'],
	['0: expected array, received number', '[1]'],
	['1: expected array, received null', JSON.stringify([[item.key, item], null])],
	['0: expected array, received object', '[{"0": "a", "1": {}}]'],
	['0: expected a [key, item] pair, received array', '[[]]'],
	['0: expected a [key, item] pair, received array', '[["a"]]'],
	['0: expected a [key, item] pair, received array', JSON.stringify([[item.key, item, 1]])]
];
test.each(invalid_caches)(
	'`deserialize_cache` throws a `SchemaError` on JSON that is not an array of entries: %s',
	(message, serialized) => {
		let error;
		try {
			deserialize_cache(serialized);
		} catch (err) {
			error = err;
		}
		assert.ok(error instanceof SchemaError);
		assert.strictEqual(error.message, message);
	}
);

test('`deserialize_cache` gives the last value of a repeated key, at its first position', () => {
	const cache = deserialize_cache(
		JSON.stringify([
			['a', { ...item, key: 'a', value: 1 }],
			['b', { ...item, key: 'b' }],
			['a', { ...item, key: 'a', value: 2 }]
		])
	);
	assert.deepEqual([...cache.keys()], ['a', 'b']);
	assert.strictEqual(cache.get('a')!.value, 2);
});

test('`deserialize_cache` names the index in the JSON of an entry after a repeated key', () => {
	const serialized = JSON.stringify([
		['a', { ...item, key: 'a' }],
		['a', { ...item, key: 'a' }],
		[1, item]
	]);
	assert.throws(() => deserialize_cache(serialized), '2: expected string, received number');
});

test('an empty cache survives `serialize_cache` and `deserialize_cache`', () => {
	assert.strictEqual(deserialize_cache(serialize_cache(new Map())).size, 0);
});
