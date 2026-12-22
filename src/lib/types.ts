// TODO maybe make this a `.d.ts`, once the build outputs them

export type ClassConstructor<TInstance, TArgs extends Array<any> = Array<any>> = new (
	...args: TArgs
) => TInstance;

export type OmitStrict<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>;

/**
 * Like `Pick` but works for type unions.
 *
 * @see https://stackoverflow.com/questions/75271774/creating-a-type-using-pick-with-a-type-that-is-defined-as-a-union-of-types
 * @see https://stackoverflow.com/users/5770132/oblosys
 */
export type PickUnion<T, K extends KeyofUnion<T>> = T extends unknown
	? K & keyof T extends never
		? never
		: Pick<T, K & keyof T>
	: never;

/**
 * Like `keyof` but works for type unions.
 *
 * @see https://stackoverflow.com/questions/75271774/creating-a-type-using-pick-with-a-type-that-is-defined-as-a-union-of-types
 * @see https://stackoverflow.com/users/5770132/oblosys
 */
export type KeyofUnion<T> = T extends unknown ? keyof T : never;

// these were thrown together quickly - is there a better way to do this?
// there are probably better names for them!
// see `Required`, `Exclude` and `Extract` for possible leads for improvements
export type PartialExcept<T, K extends keyof T> = { [P in K]: T[P] } & {
	[P in Exclude<keyof T, K>]?: T[P];
};
export type PartialOnly<T, K extends keyof T> = { [P in K]?: T[P] } & {
	[P in Exclude<keyof T, K>]: T[P];
};

export type PartialValues<T> = {
	[P in keyof T]: Partial<T[P]>;
};

/** The properties `K` of `T` with `readonly` removed. Any others are left out. */
export type Assignable<T, K extends keyof T = keyof T> = {
	-readonly [P in K]: T[P];
};

export type Defined<T> = T extends undefined ? never : T;
export type NotNull<T> = T extends null ? never : T;

export type ArrayElement<T> = T extends ReadonlyArray<infer U> ? U : never;
