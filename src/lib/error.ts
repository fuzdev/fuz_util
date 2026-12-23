/** The error that `unreachable` throws. */
export class UnreachableError extends Error {
	constructor(
		value: never,
		message = `Unreachable case: ${String(value)}`,
		options?: ErrorOptions
	) {
		super(message, options);
	}
}

/**
 * Throws an `UnreachableError`. In the last branch of an exhaustive match it makes a case left
 * unhandled a type error, since `value` is then not `never`.
 *
 * Unlike a `throw` statement it's an expression, so it works in places like Svelte markup.
 *
 * @see https://github.com/tc39/proposal-throw-expressions
 */
export const unreachable: (value: never, message?: string) => asserts value is never = (
	value,
	message
) => {
	throw new UnreachableError(value, message);
};

/**
 * The `message` of `value` when it's an `Error`, and otherwise `fallback`, which defaults to
 * `String(value)`.
 */
export const to_error_message = (value: unknown, fallback?: string): string =>
	value instanceof Error ? value.message : (fallback ?? String(value));
