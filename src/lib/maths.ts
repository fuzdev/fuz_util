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

/** The golden ratio, `(1 + Math.sqrt(5)) / 2`: https://wikipedia.org/wiki/Golden_ratio */
export const GR = 1.618033988749895;
/** `1 / GR`, the inverse of the golden ratio. */
export const GR_i = 0.6180339887498948;
/** `GR ** 2` */
export const GR_2 = 2.618033988749895;
/** `1 / GR ** 2` */
export const GR_2i = 0.38196601125010515;
/** `GR ** 3` */
export const GR_3 = 4.23606797749979;
/** `1 / GR ** 3` */
export const GR_3i = 0.2360679774997897;
/** `GR ** 4` */
export const GR_4 = 6.854101966249686;
/** `1 / GR ** 4` */
export const GR_4i = 0.14589803375031543;
/** `GR ** 5` */
export const GR_5 = 11.090169943749476;
/** `1 / GR ** 5` */
export const GR_5i = 0.09016994374947422;
/** `GR ** 6` */
export const GR_6 = 17.944271909999163;
/** `1 / GR ** 6` */
export const GR_6i = 0.0557280900008412;
/** `GR ** 7` */
export const GR_7 = 29.03444185374864;
/** `1 / GR ** 7` */
export const GR_7i = 0.03444185374863302;
/** `GR ** 8` */
export const GR_8 = 46.978713763747805;
/** `1 / GR ** 8` */
export const GR_8i = 0.02128623625220818;
/** `GR ** 9` */
export const GR_9 = 76.01315561749645;
/** `1 / GR ** 9` */
export const GR_9i = 0.013155617496424835;

/**
 * Formats a number with fixed decimal places and comma thousands separators. More than 3
 * decimals get separators too: `format_number(0.12345, 5)` is `0.12,345`.
 */
export const format_number = (n: number, decimals: number = 2): string => {
	if (!isFinite(n)) return String(n);
	return n.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};
