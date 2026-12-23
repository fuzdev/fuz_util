import * as s from '@fuzdev/fuz_schema/schema.ts';
import type { Flavored } from '@fuzdev/fuz_schema/schema.ts';

import type { Logger } from './log.ts';
import type { Result } from './result.ts';
import { json_stringify_deterministic } from './json.ts';
import { hash_sha256 } from './hash.ts';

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
	 * when the response has a content type that isn't JSON. It's `undefined` for a `HEAD`, a 204 and
	 * a 205, which have none. A cached value is stored parsed, so `parse` isn't called for it.
	 */
	parse?: (v: any) => TValue;
	/** Sent as a `Bearer` token in the `authorization` header. */
	token?: string | null;
	/**
	 * Holds the values of successful responses, for the caller to keep and share between calls.
	 *
	 * The key is the method, the URL, `params`, and a hash of `token` and `request.headers`
	 * (`to_fetch_value_cache_key`), so requests with different ones never share an entry. Requests
	 * that differ in anything else, such as `parse`, `request.body`, or credentials that a browser or
	 * your `fetch` adds, do share one, so give them separate caches. A header that changes with every
	 * request, such as a request id, means the cache is never used.
	 *
	 * The hash needs `crypto.subtle`, so in a browser a request with a `token` or headers rejects
	 * unless the page is a secure context, such as HTTPS or localhost.
	 */
	cache?: FetchValueCache | null;
	/**
	 * Whether to return a cached value without a request, however old it is. When `false`, the
	 * request carries the cached `etag` or `last-modified`, and the cached value is returned when
	 * the server answers 304.
	 * @default false
	 */
	return_early_from_cache?: boolean; // TODO name?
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
 * @throws Error on a 429, to halt a caller that would go on making requests. A rate limit
 * signalled by another status, such as 403, is a failed result.
 * @mutates options.cache - stores the parsed value of each successful response
 */
export const fetch_value = async <TValue = any, TParams = undefined>(
	url: string | URL,
	options: FetchValueOptions<TValue, TParams>
): Promise<Result<{ value: TValue; headers: Headers }, { status: number; message: string }>> => {
	const { request, params, parse, token, cache, return_early_from_cache, log, fetch } = options;

	const url_obj = typeof url === 'string' ? new URL(url) : url;
	const url_str = url_obj.href;

	const method = request?.method?.toUpperCase() ?? (params ? 'POST' : 'GET');

	const headers = new Headers(request?.headers);
	if (token && !headers.has('authorization')) {
		headers.set('authorization', 'Bearer ' + token);
	}

	// local cache?
	let cached;
	let key;
	if (cache) {
		key = await to_fetch_value_cache_key(url_str, params, method, headers);
		cached = cache.get(key);
		if (return_early_from_cache && cached) {
			log?.info('[fetch_value] cached locally and returning early', url_str);
			log?.debug('[fetch_value] cached value', cached);
			return { ok: true, value: cached.value, headers: to_cached_headers(cached) };
		}
	}

	const body =
		request?.body ?? (method === 'GET' || method === 'HEAD' ? null : JSON.stringify(params ?? {}));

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
	const etag = cached?.etag;
	if (etag && !headers.has('if-none-match')) {
		headers.set('if-none-match', etag);
	} else {
		// fall back to last-modified, ignoring if there's an etag
		const last_modified = cached?.last_modified;
		if (last_modified && !headers.has('if-modified-since')) {
			headers.set('if-modified-since', last_modified);
		}
	}

	const req = new Request(url_obj, { ...request, headers, method, body });

	log?.info('[fetch_value] fetching url with headers', url);
	log?.debug('[fetch_value] fetching with headers', print_headers(headers));
	const res = await fetch(req); // don't catch network errors
	log?.info('[fetch_value] fetched', url, res.status, print_ratelimit_headers(res.headers));
	log?.debug('[fetch_value] fetched', Object.fromEntries(res.headers.entries()));

	// throw on ratelimit
	if (res.status === 429) {
		throw Error('ratelimited exceeded fetching url ' + url);
	}

	// return from cache if it hits
	if (res.status === 304) {
		if (!cached) throw Error('unexpected 304 status without a cached value');
		log?.info('[fetch_value] cache hit', url);
		return { ok: true, value: cached.value, headers: to_cached_headers(cached) };
	}

	if (!res.ok) {
		return { ok: false, status: res.status, message: res.statusText };
	}

	const content_type = res.headers.get('content-type');
	const has_body = method !== 'HEAD' && res.status !== 204 && res.status !== 205;

	const fetched = has_body
		? await (!content_type || content_type.includes('json') ? res.json() : res.text()) // TODO hacky
		: undefined;

	const parsed = parse ? parse(fetched) : fetched;
	log?.debug('[fetch_value] fetched json', url, parsed);

	if (key) {
		const result: FetchValueCacheItem = {
			key,
			url: url_str,
			params,
			value: parsed,
			etag: res.headers.get('etag'),
			last_modified: res.headers.get('etag') ? null : res.headers.get('last-modified') // fall back to last-modified, ignoring if there's an etag
		};
		cache!.set(key, result);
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

/** The headers whose values are safe to log. Any other can hold a credential, such as `x-api-key`. */
const LOGGED_HEADERS: ReadonlySet<string> = new Set([
	'accept',
	'content-type',
	'if-modified-since',
	'if-none-match',
	'x-github-api-version'
]);

const print_headers = (headers: Headers): Record<string, string> =>
	Object.fromEntries(
		Array.from(headers, ([k, v]) => [k, LOGGED_HEADERS.has(k) ? v : '[REDACTED]'])
	);

const print_ratelimit_headers = (headers: Headers): string => {
	const limit = headers.get('x-ratelimit-limit');
	const remaining = headers.get('x-ratelimit-remaining');
	return limit || remaining ? `ratelimit ${remaining} of ${limit}` : '';
};

export const FetchValueCacheKey = s.string;
export type FetchValueCacheKey = Flavored<s.Infer<typeof FetchValueCacheKey>, 'FetchValueCacheKey'>;

/**
 * A cached `fetch_value` response. `params` is absent when the request had none,
 * and `value` when `parse` returned `undefined`, because `serialize_cache` drops them.
 * The schema drops unknown keys.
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
 * @param headers - the caller's own headers and token, which go in as a SHA-256 hash, so a saved cache
 * doesn't hold them. The URL and `params` go in as they are.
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

/**
 * Converts a serialized cache string to a `FetchValueCache`,
 * validating each key and item.
 *
 * @throws SchemaError when a key or an item doesn't match. The path of each issue starts with the
 * entry's cache key, or with the entry's index when the key itself is invalid.
 */
export const deserialize_cache = (serialized: string): FetchValueCache => {
	const cache: FetchValueCache = new Map();
	let index = 0;
	for (const [key, item] of new Map<unknown, unknown>(JSON.parse(serialized))) {
		const parsed_key = s.parse(FetchValueCacheKey, key);
		if (!parsed_key.ok) throw to_entry_error(index, parsed_key.issues);
		const parsed_item = s.parse(FetchValueCacheItem, item);
		if (!parsed_item.ok) throw to_entry_error(parsed_key.value, parsed_item.issues);
		cache.set(parsed_key.value, parsed_item.value);
		index++;
	}
	return cache;
};

const to_entry_error = (at: string | number, issues: Array<s.SchemaIssue>): s.SchemaError =>
	new s.SchemaError(issues.map((issue) => ({ ...issue, path: [at, ...issue.path] })));
