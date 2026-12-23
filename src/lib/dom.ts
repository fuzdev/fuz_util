/**
 * Whether an element is a `textarea`, an `input` of any type but `hidden`, checkboxes and buttons
 * included, or has `contenteditable` turned on by the element itself. For content inside a
 * `contenteditable` element, see `inside_editable`.
 */
export const is_editable = (el: any): boolean => {
	if (!el) return false;
	const { tagName } = el;
	return (
		(tagName === 'INPUT' && el.type !== 'hidden') ||
		tagName === 'TEXTAREA' ||
		is_content_editable(el)
	);
};

const is_content_editable = (el: any): boolean =>
	el.contentEditable === 'true' ||
	el.contentEditable === 'plaintext-only' ||
	el.contentEditable === ''; // Some browsers treat empty string as `'true'`

/**
 * Whether an element is in editable content, by the nearest `contenteditable` attribute on it or an
 * ancestor. Being an `input` or `textarea` isn't enough; `is_editable` covers those.
 */
export const inside_editable = (el: Element): boolean => {
	const found = el.closest('[contenteditable]');
	return found !== null && (found as any).contentEditable !== 'false';
};

/**
 * Whether an element is one that people interact with, judged by its tag and attributes: a button,
 * link, form control, `audio` or `video`, or any element with a `tabindex` other than -1,
 * `contenteditable` turned on, `draggable="true"`, or a role of `button`, `link`, `menuitem`, `option`,
 * `switch` or `tab`. Other roles, such as `checkbox`, don't count, and a disabled button does.
 */
export const is_interactive = (el: any): boolean => {
	if (!el) return false;

	const { tagName } = el;
	if (
		tagName === 'BUTTON' ||
		tagName === 'SELECT' ||
		tagName === 'TEXTAREA' ||
		tagName === 'A' ||
		tagName === 'AUDIO' ||
		tagName === 'VIDEO' ||
		(tagName === 'INPUT' && el.type !== 'hidden')
	) {
		return true;
	}

	const role = el.getAttribute?.('role');
	return (
		(role &&
			(role === 'button' ||
				role === 'link' ||
				role === 'menuitem' ||
				role === 'option' ||
				role === 'switch' ||
				role === 'tab')) ||
		(el.hasAttribute?.('tabindex') && el.getAttribute('tabindex') !== '-1') ||
		is_content_editable(el) ||
		el.getAttribute?.('draggable') === 'true'
	);
};

/**
 * Stops an event's propagation and its default action, and returns the event.
 *
 * @param immediate - whether to also keep the event from the element's remaining listeners, with
 *   `stopImmediatePropagation`
 */
export const swallow = <
	T extends Pick<Event, 'preventDefault' | 'stopPropagation' | 'stopImmediatePropagation'>
>(
	event: T,
	immediate = true,
	preventDefault = true
): T => {
	if (preventDefault) event.preventDefault();
	if (immediate) {
		event.stopImmediatePropagation();
	} else {
		event.stopPropagation();
	}
	return event;
};

/**
 * Whether an input method (IME) holds the key of a keyboard event, so that nothing else should act
 * on it, such as submitting a form on the Enter that confirms the composed text. Checks the three
 * ways browsers report it: `isComposing`, a `key` of `Process`, and a `keyCode` of 229, the only
 * one Safari gives that Enter.
 */
export const is_key_composing = (event: {
	readonly isComposing: boolean;
	readonly key: string;
	/** Deprecated in the DOM's types, and still the only sign in Safari. */
	readonly keyCode?: number;
}): boolean => event.isComposing || event.key === 'Process' || event.keyCode === 229;

// TODO improve these types, the motivation was the strictness of Svelte DOM types
/**
 * Creates an event handler that calls `cb` with the `value` of the event's target. It calls `swallow`
 * on the event first, unless `swallow_event` is `false`.
 */
export const handle_target_value =
	(cb: (value: any, event: any) => void, swallow_event = true) =>
	(e: any): void => {
		if (swallow_event) swallow(e);
		cb(e.target.value, e);
	};

/** Whether the page is inside an iframe, `false` where there's no `window`. */
export const is_iframed = (): boolean => {
	if (typeof window === 'undefined') return false;
	try {
		return window.self !== window.top;
	} catch (_err) {
		return true; // a refused read means there's another page above this one
	}
};
