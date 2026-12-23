import type { Flavored } from '@fuzdev/fuz_schema/schema.ts';
import { round } from './maths.ts';

// TODO for high-performance usecases, we may want to add variants for any that return a new array to reuse a single array
// I've run into cases where this is a massive perceptible UX difference

// https://stackoverflow.com/questions/2353211/hsl-to-rgb-color-conversion

export type Hsl = [Hue, Saturation, Lightness];
/**
 * A hue angle in degrees, the unit CSS uses for both `hsl()` and `oklch()`.
 * Conversions accept any angle and return one in [0, 360).
 */
export type Hue = Flavored<number, 'Hue'>;
/** An HSL saturation, from 0 to 1. */
export type Saturation = Flavored<number, 'Saturation'>;
/** A lightness, from 0 to 1. */
export type Lightness = Flavored<number, 'Lightness'>;

export type Rgb = [Red, Green, Blue];
/** A red component, from 0 to 255. */
export type Red = Flavored<number, 'Red'>;
/** A green component, from 0 to 255. */
export type Green = Flavored<number, 'Green'>;
/** A blue component, from 0 to 255. */
export type Blue = Flavored<number, 'Blue'>;

/**
 * Packs an RGB color into a `0xrrggbb` number. Each component must be an integer from 0 to 255.
 * Another value can give a wrong number, with no error.
 */
export const rgb_to_hex = (r: number, g: number, b: number): number => (r << 16) + (g << 8) + b;

/** Unpacks a `0xrrggbb` number, the inverse of `rgb_to_hex`. */
export const hex_to_rgb = (hex: number): Rgb => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

const HEX_STRING_MATCHER = /^#?(?:[\da-f]{6}|[\da-f]{8})$/i;

/**
 * Parses a `#rrggbb` color, with or without the `#`. The alpha of `#rrggbbaa` is dropped.
 *
 * @throws Error if it isn't 6 or 8 hex digits, so for the short `#rgb` too
 */
export const hex_string_to_rgb = (hex: string): Rgb => {
	if (!HEX_STRING_MATCHER.test(hex)) throw new Error('invalid hex string');
	var h = hex[0] === '#' ? hex.substring(1) : hex;
	return [parseInt(h[0]! + h[1]!, 16), parseInt(h[2]! + h[3]!, 16), parseInt(h[4]! + h[5]!, 16)];
};

/** Formats a color as `#rrggbb`. Each component must be an integer from 0 to 255. */
export const rgb_to_hex_string = (r: number, g: number, b: number): string =>
	'#' + to_hex_component(r) + to_hex_component(g) + to_hex_component(b);

/**
 * The two hex digits of an integer from 0 to 255. Another value gives malformed text and no error:
 * `12.5` is `c.8`.
 */
export const to_hex_component = (v: number): string => {
	var h = v.toString(16);
	return h.length === 1 ? '0' + h : h;
};

/**
 * Converts RGB components in [0, 255] to a hue in degrees and a saturation and lightness in [0, 1].
 * The saturation and lightness are rounded to two decimals, so `hsl_to_rgb` may not give back the
 * same color. A gray has a hue of 0.
 *
 * @see https://wikipedia.org/wiki/HSL_color_space for the formula
 */
export const rgb_to_hsl = (r: number, g: number, b: number): Hsl => {
	var r2 = r / 255;
	var g2 = g / 255;
	var b2 = b / 255;
	var max = Math.max(r2, g2, b2);
	var min = Math.min(r2, g2, b2);
	var l: Lightness = (max + min) / 2;
	var h!: Hue, s: Saturation;
	if (max === min) {
		h = s = 0; // achromatic
	} else {
		var d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		switch (max) {
			case r2:
				h = (g2 - b2) / d + (g2 < b2 ? 6 : 0);
				break;
			case g2:
				h = (b2 - r2) / d + 2;
				break;
			case b2:
				h = (r2 - g2) / d + 4;
				break;
		}
		h = (h * 60) % 360; // a hue just under a full turn can round up to it
	}
	return [h, round(s, 2), round(l, 2)];
};

/**
 * Converts a hue in degrees, at any angle, and a saturation and lightness in [0, 1] to RGB
 * components, integers in [0, 255].
 *
 * @see https://wikipedia.org/wiki/HSL_color_space for the formula
 */
export const hsl_to_rgb = (h: Hue, s: Saturation, l: Lightness): Rgb => {
	var r: number, g: number, b: number;
	if (s === 0) {
		r = g = b = l; // achromatic
	} else {
		var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
		var p = 2 * l - q;
		var t = (((h / 360) % 1) + 1) % 1; // any angle wraps to a fraction of a turn in [0, 1)
		r = hue_to_rgb_component(p, q, t + 1 / 3);
		g = hue_to_rgb_component(p, q, t);
		b = hue_to_rgb_component(p, q, t - 1 / 3);
	}
	return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
};

/** The HSL-to-RGB channel helper, with the hue `t` as a fraction of a turn. */
export const hue_to_rgb_component = (p: number, q: number, t: number): number => {
	var t2 = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
	if (t2 < 1 / 6) return p + (q - p) * 6 * t2;
	if (t2 < 1 / 2) return q;
	if (t2 < 2 / 3) return p + (q - p) * (2 / 3 - t2) * 6;
	return p;
};

export const hsl_to_hex = (h: Hue, s: Saturation, l: Lightness): number => {
	var rgb = hsl_to_rgb(h, s, l); // TODO could safely use the optimized variant
	return rgb_to_hex(rgb[0], rgb[1], rgb[2]);
};

export const hsl_to_hex_string = (h: Hue, s: Saturation, l: Lightness): string => {
	var rgb = hsl_to_rgb(h, s, l); // TODO could safely use the optimized variant
	return rgb_to_hex_string(rgb[0], rgb[1], rgb[2]);
};

/** Formats a color as CSS like `hsl(120 50% 50%)`, with each part rounded to a whole number. */
export const hsl_to_string = (h: Hue, s: Saturation, l: Lightness): string =>
	`hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

export const hex_string_to_hsl = (hex: string): Hsl => {
	var rgb = hex_string_to_rgb(hex); // TODO could safely use the optimized variant
	return rgb_to_hsl(rgb[0], rgb[1], rgb[2]);
};

const HSL_STRING_MATCHER = /^(hsl\()?\s*(\d+)[,\s]\s*(\d+)%,?\s*(\d+)%/;

/**
 * Parses `hsl(120 50% 50%)`, also with commas or without the `hsl(`, but not `hsla(`. The numbers
 * must be whole and unsigned, and the hue has no unit. Whatever follows the lightness is ignored, an
 * alpha included. The hue isn't normalized to [0, 360).
 *
 * @throws Error if the text doesn't match
 */
export const parse_hsl_string = (hsl: string): Hsl => {
	var match = HSL_STRING_MATCHER.exec(hsl);
	if (!match) throw new Error('invalid HSL string');
	return [Number(match[2]), Number(match[3]) / 100, Number(match[4]) / 100];
};

/** Decimal only, so `Number`'s hex/binary/octal forms like `0x10` are rejected. */
const HUE_STRING_MATCHER = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?:deg)?\s*$/iu;

/**
 * Parses a hue in degrees from a number or a numeric string, with an optional
 * `deg` unit. The value is returned as-is, not normalized to [0, 360).
 *
 * @returns the hue, or `null` for empty, non-numeric, or non-finite input
 */
export const parse_hue = (value: unknown): Hue | null => {
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	if (typeof value !== 'string') return null;
	var match = HUE_STRING_MATCHER.exec(value);
	if (!match) return null;
	var parsed = Number(match[1]);
	return Number.isFinite(parsed) ? parsed : null;
};

// TODO either add an hsla variant or support alpha in the hsl variant
