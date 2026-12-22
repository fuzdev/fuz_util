export type Counter = () => number;

export type CreateCounter = (initial?: number) => Counter;

/**
 * Creates a function that returns `initial`, 0 by default, on its first call and one more on each
 * call after.
 */
export const create_counter: CreateCounter = (count = 0) => {
	let c = count;
	return () => c++;
};
