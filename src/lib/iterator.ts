/** Counts the items of an iterable by iterating to its end, which uses up an iterator. */
export const count_iterator = (iterator: Iterable<unknown>): number => {
	var count = 0;
	for (var _ of iterator) count++;
	return count;
};
