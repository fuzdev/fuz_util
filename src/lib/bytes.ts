const encoder = new TextEncoder();

/**
 * Encodes a string as UTF-8, or wraps binary data in a `Uint8Array` over the same memory. A
 * `Uint8Array` is returned as it is.
 *
 * @throws TypeError if `data` is anything else, a bare `SharedArrayBuffer` included, though a view
 * over one is fine
 */
export const to_bytes = (data: Uint8Array | BufferSource | string): Uint8Array => {
	if (typeof data === 'string') return encoder.encode(data);
	// `isView` and the tag hold across realms, where `instanceof` fails
	if (ArrayBuffer.isView(data)) {
		return data instanceof Uint8Array
			? data
			: new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	}
	const tag = Object.prototype.toString.call(data);
	if (tag === '[object ArrayBuffer]') return new Uint8Array(data);
	throw new TypeError(`expected a string, an ArrayBuffer, or a view of one, received ${tag}`);
};

/**
 * Formats a byte count like `512 B`, `1.2 KB` or `3.4 MB`, in units of 1024. The largest unit is
 * `GB`.
 */
export const format_bytes = (n: number): string => {
	if (n < 1024) return n + ' B';
	if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
	if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
	return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
};
