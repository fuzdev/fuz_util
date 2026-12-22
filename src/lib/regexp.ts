/**
 * Escapes a string for literal matching in a RegExp. It leaves `-` alone, so the result isn't safe
 * inside a character class like `[…]`.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/RegularExpressions
 */
export const escape_regexp = (str: string): string => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Sets the `lastIndex` of a global or sticky regexp to 0, so that its next `test` or `exec` starts
 * at the beginning of the string. Returns the same regexp.
 */
export const reset_regexp = <T extends RegExp>(regexp: T): T => {
	if (regexp.global || regexp.sticky) {
		regexp.lastIndex = 0;
	}
	return regexp;
};
