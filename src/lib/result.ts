/** A success or a failure, told apart by `ok`, each with its own fields beside it. */
export type Result<TValue = object, TError = object> =
	({ ok: true } & TValue) | ({ ok: false } & TError);

export const OK = Object.freeze({ ok: true } as const);

export const NOT_OK = Object.freeze({ ok: false } as const);

/**
 * Returns the `value` of a `Result` that the caller expects to be `ok`.
 *
 * @param message - for the error, in place of the result's own `message`
 * @throws ResultError if `result.ok` is false
 */
export const unwrap = <TValue extends { value?: unknown }, TError extends { message?: string }>(
	result: Result<TValue, TError>,
	message?: string
): TValue['value'] => {
	if (!result.ok) throw new ResultError(result, message);
	return result.value;
};

/**
 * Thrown by `unwrap`, with the failed `Result` as `result`, so that a handler can read its other
 * fields. The error's message is the `message` argument, or else the result's, or else
 * `DEFAULT_MESSAGE`.
 */
export class ResultError extends Error {
	static DEFAULT_MESSAGE = 'unknown error';

	readonly result: { ok: false; message?: string };

	constructor(result: { ok: false; message?: string }, message?: string, options?: ErrorOptions) {
		super(message ?? result.message ?? ResultError.DEFAULT_MESSAGE, options);
		this.result = result;
	}
}

/**
 * Returns a `Result` that the caller expects to have failed, the opposite of `unwrap`.
 *
 * @throws Error if `result.ok` is true
 */
export const unwrap_error = <TError extends object>(
	result: Result<object, TError>,
	message = 'Failed to unwrap result error'
): { ok: false } & TError => {
	if (result.ok) throw Error(message);
	return result;
};
