/**
 * WordPress dependencies
 */
import { privateApis as richTextPrivateApis } from '@wordpress/rich-text';

/**
 * Internal dependencies
 */
import { unlock } from './lock-unlock';

type SubscribeOwnedListener = < K extends keyof DocumentEventMap >(
	element: HTMLElement,
	eventType: K,
	callback: ( event: DocumentEventMap[ K ] ) => void,
	capture?: boolean
) => () => void;

/**
 * Listens for an event on an editable element, also while a focused editing
 * host around it is the event target.
 *
 * When a block supports `editableRoot` and has siblings, the writing flow
 * wrapper becomes the contentEditable editing host and holds focus, so
 * keyboard and input events target the wrapper instead of the block's
 * RichText. A listener added to the RichText element with `addEventListener`
 * then never fires. This private `@wordpress/rich-text` API calls the
 * callback whenever the selection is inside the element.
 *
 * @return Unsubscribe function.
 */
export const subscribeOwnedListener: SubscribeOwnedListener =
	unlock( richTextPrivateApis ).subscribeOwnedListener;
