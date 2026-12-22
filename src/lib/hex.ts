/** Encodes bytes as lowercase hex, two digits for each. */
export const to_hex = (bytes: Uint8Array): string => {
	const lookup = get_byte_to_hex();
	let hex = '';
	for (const byte of bytes) {
		hex += lookup[byte];
	}
	return hex;
};

/**
 * Decodes hex in either case, ignoring whitespace. Returns `null` when the rest isn't pairs of hex
 * digits, so for a `0x` prefix too.
 */
export const from_hex = (hex: string): Uint8Array | null => {
	const clean = hex.replace(/\s/g, '');
	if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) return null;
	const bytes = new Uint8Array(clean.length / 2);
	for (let i = 0; i < clean.length; i += 2) {
		bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
	}
	return bytes;
};

/** The two hex digits of each byte value, computed on the first call of `get_byte_to_hex`. */
let byte_to_hex: Array<string> | undefined;
const get_byte_to_hex = (): Array<string> => {
	if (byte_to_hex === undefined) {
		byte_to_hex = new Array(256); // 256 possible byte values (0x00-0xff)
		for (let i = 0; i < 256; i++) {
			byte_to_hex[i] = i.toString(16).padStart(2, '0');
		}
	}
	return byte_to_hex;
};
