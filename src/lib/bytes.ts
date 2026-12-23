const encoder = new TextEncoder();

/**
 * Encodes a string as UTF-8, or wraps binary data in a `Uint8Array` over the same memory. A
 * `Uint8Array` is returned as it is.
 */
export const to_bytes = (data: Uint8Array | BufferSource | string): Uint8Array => {
	if (typeof data === 'string') return encoder.encode(data);
	if (data instanceof Uint8Array) return data;
	// `instanceof` fails across realms, and `new Uint8Array(null)` is empty where this must throw
	if (Object.prototype.toString.call(data) === '[object ArrayBuffer]') {
		return new Uint8Array(data as ArrayBuffer);
	}
	const view = data as ArrayBufferView;
	return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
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
