export const clamp = (n: number, min: number, max: number): number =>
	Math.min(Math.max(n, min), max);

/** Linear interpolation from `a` to `b`, extrapolating for an `amount` outside [0, 1]. */
export const lerp = (a: number, b: number, amount: number): number => (1 - amount) * a + amount * b;

/**
 * Rounds to a number of decimal places, with `Math.round` on `n * 10 ** decimals`. So
 * `round(-1.5, 0)` is -1, and `round(1.005, 2)` is 1, since the product is just under 100.5.
 */
export const round = (n: number, decimals: number): number => {
	const mult = 10 ** decimals;
	return Math.round(n * mult) / mult;
};

/** Formats a number with fixed decimal places and comma thousands separators. */
export const format_number = (n: number, decimals: number = 2): string => {
	if (!isFinite(n)) return String(n);
	const [integer, fraction] = n.toFixed(decimals).split('.');
	const grouped = integer!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	return fraction === undefined ? grouped : grouped + '.' + fraction;
};
