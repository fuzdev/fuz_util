import * as s from '@fuzdev/fuz_schema/schema.ts';
import type { Flavored } from '@fuzdev/fuz_schema/schema.ts';

import type { Logger } from './log.ts';
import type { Result } from './result.ts';
import { hash_sha256 } from './hash.ts';
import { json_stringify_deterministic } from './json.ts';

const DEFAULT_GITHUB_API_ACCEPT_HEADER = 'application/vnd.github+json';
const DEFAULT_GITHUB_API_VERSION_HEADER = '2022-11-28';

export interface FetchValueOptions<TValue, TParams = undefined> {
	/**
	 * Options for the `Request`. Its `method`, `body`, and `headers` take precedence over what the
	 * other options set.
	 */
	request?: RequestInit;
	/**
	 * Sent as the JSON body, which is `{}` when a method other than `GET` or `HEAD` has no
	 * `params`. The method defaults to `POST` when `params` is truthy, and to `GET`
	 * otherwise. A `GET` or `HEAD` sends no `params`: put them in the URL.
	 */
	params?: TParams;
	/**
	 * Maps the response's body to the returned `value`. The body is decoded as JSON, or as text
	 * when the response has a content type without `json` in it. It's `undefined` for a `HEAD`, a 204
	 * and a 205, which have none. A cached value is stored parsed, so `parse` isn't called for it.
	 */
	parse?: (v: any) => TValue;
	/** Sent as a `Bearer` token in the `authorization` header. */
	token?: string | null;
	/**
	 * Holds the values of successful responses, for the caller to keep and share between calls.
	 * Calls share the stored value itself, so don't change it.
	 *
	 * The key is the method, the URL, `params`, and a hash of `token` and these of `request.headers`:
	 * `accept`, `accept-language`, `content-type`, and `x-github-api-version`.
	 * Requests that differ in anything else, such as `parse` or the cookies a browser adds, share an
	 * entry, so give them separate caches.
	 *
	 * A request skips the cache, with a warning to `log`, when it has any other header, a method other
	 * than `GET`, `HEAD`, or `POST`, or any option in `request` but `method`, `headers`, and `signal`,
	 * such as `body` or `credentials`. Only a 200 or a 203 is stored, and not with
	 * `cache-control: no-store`. Another successful response removes the entry, and so does a
	 * 304 with `no-store`. A failed one leaves it.
	 *
	 * The URL and `params` are stored as plain text, so don't cache a request that has a secret in
	 * them. The hash needs a secure context in a browser, such as HTTPS or localhost.
	 */
	cache?: FetchValueCache | null;
	/**
	 * Whether to return a cached value without a request, however old it is, so that a repeated
	 * `POST` isn't sent. When `false`, a `GET` or `HEAD` carries the cached `etag` or
	 * `last-modified`, and the cached value is returned when the server answers 304. A `POST` is
	 * sent again as it was, and so is a request that was redirected.
	 * @default false
	 */
	return_early_from_cache?: boolean; // TODO name?
	/**
	 * Logs each request and response. Headers are logged by name, with the values of a few that hold
	 * no secret, and URLs without their query or hash. A secret in the URL's path is logged.
	 */
	log?: Logger;
	/**
	 * The `fetch` to call, required so the network is always handed in:
	 * pass `globalThis.fetch` on Node and in browsers, `net.fetch` on the gro runtime,
	 * which has no global `fetch`.
	 */
	fetch: typeof globalThis.fetch;
}

/**
 * Calls `fetch` with JSON defaults and an optional cache, and returns the decoded body, or a
 * failed `Result` for a response whose status isn't ok.
 *
 * A failed result's `message` is the response's status text, which can be empty. Network errors,
 * a body that isn't valid JSON when JSON is expected, and errors from `parse` are thrown.
 *
 * The returned `headers` are the response's, or for a cached value only its `etag` or
 * `last-modified`.
 *
 * @throws Error on a 429, to halt a caller that would go on making requests, and on a 304 to a
 * request that sent no validator from the cache, as when `request.headers` has its own
 * `if-none-match`. A rate limit signalled by another status, such as 403, is a failed result.
 * @mutates options.cache - stores the parsed value of a successful response, or removes the entry
 * it outdates
 */
export const fetch_value = async <TValue = any, TParams = undefined>(
	url: string | URL,
	options: FetchValueOptions<TValue, TParams>
): Promise<Result<{ value: TValue; headers: Headers }, { status: number; message: string }>> => {
	const { request, params, parse, token, return_early_from_cache, log, fetch } = options;

	// copy `url` here, and write `params` out below, before the first `await`: the caller may change
	// either right after the call
	const url_obj = to_url(url);
	const url_str = url_obj.href;
	const url_printed = print_url(url_obj);
	if (url_obj.username || url_obj.password) {
		// `Request` refuses these too, with a message that has the password
		throw TypeError('url includes credentials: ' + url_printed);
	}

	const method = request?.method?.toUpperCase() ?? (params ? 'POST' : 'GET');

	const body =
		request?.body ?? (method === 'GET' || method === 'HEAD' ? null : JSON.stringify(params ?? {}));

	const headers = to_request_headers(request?.headers);

	// local cache?
	const skipped_for = options.cache ? to_uncached_part(method, headers, request) : null;
	const cache = skipped_for === null ? options.cache : null;
	if (skipped_for !== null) {
		log?.warn('[fetch_value] skipping the cache for the ' + skipped_for, url_printed);
	}

	if (token && !headers.has('authorization')) {
		try {
			headers.set('authorization', 'Bearer ' + token);
		} catch {
			throw TypeError('token is not a valid header value'); // the original's message has the token
		}
	}

	let cached: FetchValueCacheItem | undefined;
	let key = '';
	if (cache) {
		key = await to_fetch_value_cache_key(url_str, params, method, headers);
		cached = cache.get(key);
		// a URL can end with the text that `params` add to the key of another
		if (cached?.url !== url_str) cached = undefined;
		if (return_early_from_cache && cached) {
			log?.info('[fetch_value] cached locally and returning early', url_printed);
			return { ok: true, value: cached.value, headers: to_cached_headers(cached) };
		}
	}

	if (!headers.has('accept')) {
		headers.set(
			'accept',
			url_obj.hostname === 'api.github.com' ? DEFAULT_GITHUB_API_ACCEPT_HEADER : 'application/json'
		);
	}
	if (
		headers.get('accept') === DEFAULT_GITHUB_API_ACCEPT_HEADER &&
		!headers.has('x-github-api-version')
	) {
		headers.set('x-github-api-version', DEFAULT_GITHUB_API_VERSION_HEADER);
	}
	// `Request` sets the type of a form or a blob itself, a form's with its boundary
	if (typeof body === 'string' && !headers.has('content-type')) {
		headers.set('content-type', 'application/json');
	}

	const send = async (validator: [name: string, value: string] | null): Promise<Response> => {
		const sent_headers = new Headers(headers);
		if (validator) sent_headers.set(...validator);
		const req = new Request(url_str, { ...request, headers: sent_headers, method, body });
		log?.info('[fetch_value] fetching url with headers', url_printed);
		log?.debug('[fetch_value] fetching with headers', print_headers(sent_headers));
		const res = await fetch(req); // don't catch network errors
		log?.info(
			'[fetch_value] fetched',
			url_printed,
			res.status,
			print_ratelimit_headers(res.headers)
		);
		log?.debug('[fetch_value] fetched', print_headers(res.headers));
		return res;
	};

	let validator = cached ? to_validator(cached, method) : null;
	let res = await send(validator);
	if (validator && res.status === 304 && res.redirected) {
		// the validator isn't from the URL that answered, so the 304 says nothing about `cached`
		validator = null;
		res = await send(validator);
	}

	// throw on ratelimit
	if (res.status === 429) {
		throw Error('ratelimited exceeded fetching url ' + url_printed);
	}

	// return from cache if it hits
	if (res.status === 304) {
		if (!cached || !validator)
			throw Error('unexpected 304 status for a request that asked about no cached value');
		log?.info('[fetch_value] cache hit', url_printed);
		if (has_no_store(res.headers)) cache?.delete(key);
		return { ok: true, value: cached.value, headers: to_cached_headers(cached) };
	}

	if (!res.ok) {
		return { ok: false, status: res.status, message: res.statusText };
	}

	// before the body is read, which can throw
	const storable = is_storable(res);
	if (!storable) cache?.delete(key);

	const content_type = res.headers.get('content-type');

	const has_body = method !== 'HEAD' && res.status !== 204 && res.status !== 205;

	let fetched;
	try {
		fetched = has_body
			? await (!content_type || content_type.includes('json') ? res.json() : res.text()) // TODO hacky
			: undefined;
	} catch (error) {
		if ((error as Error | null)?.name !== 'SyntaxError') throw error;
		// the original's message quotes the body
		throw SyntaxError(`invalid JSON in the ${res.status} response fetching url ${url_printed}`);
	}

	const parsed = parse ? parse(fetched) : fetched;

	if (cache && storable) {
		// a redirect's validators are for the URL it led to, which can change
		const etag = res.redirected ? null : res.headers.get('etag');
		const last_modified = res.redirected ? null : res.headers.get('last-modified');
		cache.set(key, {
			key,
			url: url_str,
			params,
			value: parsed,
			etag,
			last_modified: etag ? null : last_modified // fall back to last-modified, ignoring if there's an etag
		});
	}

	return { ok: true, value: parsed, headers: res.headers };
};

/** The headers a cache item keeps of its response, its `etag` or `last-modified`. */
const to_cached_headers = (cached: FetchValueCacheItem): Headers => {
	const headers = new Headers();
	if (cached.etag) {
		headers.set('etag', cached.etag);
	}
	if (cached.last_modified) {
		headers.set('last-modified', cached.last_modified);
	}
	return headers;
};

/** The header that asks the server whether `cached` is still current, or `null` to ask in full. */
const to_validator = (
	cached: FetchValueCacheItem,
	method: string
): [name: string, value: string] | null => {
	// on another method a server answers a matching `if-none-match` with a 412
	if (method !== 'GET' && method !== 'HEAD') return null;
	if (cached.etag) return ['if-none-match', cached.etag];
	if (cached.last_modified) return ['if-modified-since', cached.last_modified];
	return null;
};

/** The methods that use the cache. A repeated `PUT`, `PATCH`, or `DELETE` has to be sent. */
const CACHED_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST']);

/** The options in `request` that the cache key holds or that don't change the response. */
const CACHED_OPTIONS: ReadonlySet<string> = new Set(['method', 'headers', 'signal']);

/**
 * The first part of a request that keeps it from the cache, by name, or `null` when it can use it.
 * The key leaves out the other headers and options, so a request with one would get another's value.
 */
const to_uncached_part = (
	method: string,
	headers: Headers,
	request: RequestInit | undefined
): string | null => {
	if (!CACHED_METHODS.has(method)) return 'method ' + method;
	for (const name of headers.keys()) {
		if (!KEYED_HEADERS.has(name)) return 'header ' + name;
	}
	for (const [name, value] of Object.entries(request ?? {})) {
		if (value != null && !CACHED_OPTIONS.has(name)) return 'option ' + name;
	}
	return null;
};

/** Other statuses, such as a 202 or a 206, can hold something other than the whole answer. */
const is_storable = (res: Response): boolean =>
	(res.status === 200 || res.status === 203) && !has_no_store(res.headers);

/** Whether `cache-control` has the directive `no-store`. */
const has_no_store = (headers: Headers): boolean =>
	(headers.get('cache-control') ?? '')
		.split(',')
		.some((directive) => directive.trim().toLowerCase() === 'no-store');

/** Throws without the text of an invalid `url` that can hold a secret, which `URL`'s error has. */
const to_url = (url: string | URL): URL => {
	try {
		return new URL(url);
	} catch {
		const text = String(url);
		// credentials can't be told apart in a URL that doesn't parse
		throw TypeError('invalid url' + (text.includes('@') ? '' : ': ' + text.split(/[?#]/)[0]));
	}
};

/** Throws without the value of an invalid header, which the message of `Headers` has. */
const to_request_headers = (init: HeadersInit | undefined): Headers => {
	try {
		return new Headers(init);
	} catch (error) {
		if ((error as Error | null)?.name !== 'TypeError') throw error;
		throw TypeError('request.headers has an invalid name or value');
	}
};

/** `url` without the parts that can hold a secret: the credentials, the query, and the hash. */
const print_url = (url: URL): string => {
	const printed = new URL(url);
	printed.username = '';
	printed.password = '';
	printed.search = '';
	printed.hash = '';
	return printed.href;
};

/**
 * The request headers whose values are in the cache key. Each picks or shapes the response, and
 * holds no secret. A conditional header or a `range` doesn't belong here: what it gets back isn't
 * the whole answer.
 */
const KEYED_HEADERS: ReadonlySet<string> = new Set([
	'accept',
	'accept-language',
	'content-type',
	'x-github-api-version'
]);

/**
 * The headers whose values are logged. An `etag` is left out because it is an opaque value that can
 * identify a user.
 */
const PRINTED_HEADERS: ReadonlySet<string> = new Set([
	...KEYED_HEADERS,
	'if-modified-since',
	'last-modified'
]);

const print_headers = (headers: Headers): Record<string, string> =>
	Object.fromEntries(
		Array.from(headers, ([name, value]) => [name, PRINTED_HEADERS.has(name) ? value : '[REDACTED]'])
	);

const print_ratelimit_headers = (headers: Headers): string => {
	const limit = headers.get('x-ratelimit-limit');
	const remaining = headers.get('x-ratelimit-remaining');
	return limit || remaining ? `ratelimit ${remaining} of ${limit}` : '';
};

export const FetchValueCacheKey = s.string;
export type FetchValueCacheKey = Flavored<s.Infer<typeof FetchValueCacheKey>, 'FetchValueCacheKey'>;

/**
 * A cached `fetch_value` response. `params` and `value` are optional because `serialize_cache` drops
 * one that's `undefined`. The schema drops unknown keys.
 */
export interface FetchValueCacheItem {
	key: string;
	url: string;
	params?: any;
	value?: any;
	etag: string | null;
	last_modified: string | null;
}

export const FetchValueCacheItem: s.Schema<FetchValueCacheItem, FetchValueCacheItem> =
	s.strip_object({
		key: FetchValueCacheKey,
		url: s.string,
		params: s.optional(s.unknown),
		value: s.optional(s.unknown),
		etag: s.nullable(s.string),
		last_modified: s.nullable(s.string)
	});

export type FetchValueCache = Map<string, FetchValueCacheItem>;

const KEY_SEPARATOR = '::';

/**
 * The key `fetch_value` caches a response by.
 *
 * @param headers - the caller's own headers, with a `token` as its `authorization` header. They go in
 * as a SHA-256 hash, so a saved cache doesn't hold them. The URL and `params` go in as they are.
 */
export const to_fetch_value_cache_key = async (
	url: string,
	params: any,
	method: string,
	headers?: Headers
): Promise<FetchValueCacheKey> => {
	let key = method + KEY_SEPARATOR + url;
	if (params != null) {
		key += KEY_SEPARATOR + json_stringify_deterministic(params);
	}
	const entries = headers && Array.from(headers); // sorted by name, and lowercased
	if (entries?.length) {
		key += KEY_SEPARATOR + 'headers:' + (await hash_sha256(JSON.stringify(entries)));
	}
	return key;
};

/**
 * Converts `FetchValueCache` to a JSON string that `deserialize_cache` reads. A `value` is
 * stored as JSON, so a `Map` that `parse` returned comes back as an empty object, and a `Date` as a
 * string.
 */
export const serialize_cache = (cache: FetchValueCache): string =>
	JSON.stringify(Array.from(cache.entries()));

/** The entries of a cache, whose keys and items `deserialize_cache` checks one by one. */
const SerializedCache = s.array(
	s.pipe(
		s.array(s.unknown),
		s.check((entry: Array<unknown>) => entry.length === 2, 'a [key, item] pair')
	)
);

/**
 * Converts a serialized cache string to a `FetchValueCache`,
 * validating each key and item.
 *
 * @throws SyntaxError when `serialized` isn't JSON
 * @throws SchemaError when the JSON isn't an array of `[key, item]` pairs, or a key or an item
 * doesn't match
 */
export const deserialize_cache = (serialized: string): FetchValueCache => {
	const cache: FetchValueCache = new Map();
	const entries = s.parse_or_throw(SerializedCache, JSON.parse(serialized));
	for (const [index, [key, item]] of entries.entries()) {
		const parsed_key = s.parse(FetchValueCacheKey, key);
		if (!parsed_key.ok) throw to_entry_error(index, parsed_key.issues);
		const parsed_item = s.parse(FetchValueCacheItem, item);
		if (!parsed_item.ok) throw to_entry_error(parsed_key.value, parsed_item.issues);
		cache.set(parsed_key.value, parsed_item.value);
	}
	return cache;
};

const to_entry_error = (at: string | number, issues: Array<s.SchemaIssue>): s.SchemaError =>
	new s.SchemaError(issues.map((issue) => ({ ...issue, path: [at, ...issue.path] })));
