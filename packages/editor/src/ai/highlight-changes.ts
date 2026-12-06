/**
 * WordPress dependencies
 */
import { speak } from '@wordpress/a11y';
import { __, _n, sprintf } from '@wordpress/i18n';

/**
 * Internal dependencies
 */
import { findBlockElement } from '../find-block-element';

/**
 * How long a change of the AI stays highlighted, in milliseconds. The
 * stylesheets' animations fade out over the same time.
 */
export const HIGHLIGHT_DURATION = 1000;

/**
 * The class of a block the AI changed, in the visual editor.
 */
export const BLOCK_HIGHLIGHT_CLASS_NAME = 'is-ai-changed';

/**
 * The class of the text the AI changed, in the text editor.
 */
export const TEXT_HIGHLIGHT_CLASS_NAME = 'ai-changed-text';

const timers = new Map< string, ReturnType< typeof setTimeout > >();

/**
 * Tells whether the user asked for less motion.
 *
 * @param view The window to ask.
 */
export function prefersReducedMotion( view: Window ): boolean {
	return !! view.matchMedia?.( '(prefers-reduced-motion: reduce)' ).matches;
}

/**
 * Scrolls to the element when it is outside the view: smoothly, or at once
 * with reduced motion.
 *
 * @param element The element.
 */
function scrollIntoViewIfNeeded( element: HTMLElement ) {
	const view = element.ownerDocument.defaultView;
	if ( ! view ) {
		return;
	}
	const { top, bottom } = element.getBoundingClientRect();
	if ( bottom > 0 && top < view.innerHeight ) {
		return;
	}
	element.scrollIntoView( {
		block: 'center',
		behavior: prefersReducedMotion( view ) ? 'auto' : 'smooth',
	} );
}

/**
 * Highlights the blocks the AI changed for a moment, scrolls to the first
 * one when it is outside the view, and tells screen readers how many
 * blocks changed. A block highlighted again starts its highlight over.
 *
 * @param clientIds The blocks, in document order. Empty when the AI only
 *                  changed the front matter.
 */
export function highlightBlocks( clientIds: string[] ) {
	if ( ! clientIds.length ) {
		announceChange();
		return;
	}
	// The new blocks are rendered after the change.
	window.requestAnimationFrame( () => {
		clientIds.forEach( ( clientId, index ) => {
			const element = findBlockElement( clientId );
			if ( ! element ) {
				return;
			}
			// Taking the class off and adding it back after a layout starts
			// the animation over.
			element.classList.remove( BLOCK_HIGHLIGHT_CLASS_NAME );
			void element.offsetWidth;
			element.classList.add( BLOCK_HIGHLIGHT_CLASS_NAME );
			clearTimeout( timers.get( clientId ) );
			timers.set(
				clientId,
				setTimeout( () => {
					timers.delete( clientId );
					findBlockElement( clientId )?.classList.remove(
						BLOCK_HIGHLIGHT_CLASS_NAME
					);
				}, HIGHLIGHT_DURATION )
			);
			if ( index === 0 ) {
				scrollIntoViewIfNeeded( element );
			}
		} );
	} );
	speak(
		sprintf(
			/* translators: %d: The number of blocks. */
			_n(
				'The AI changed %d block.',
				'The AI changed %d blocks.',
				clientIds.length,
				'mark-bricks'
			),
			clientIds.length
		)
	);
}

/**
 * Tells screen readers that the AI changed the document, when there is no
 * block to count, as in the text editor or for the front matter.
 */
export function announceChange() {
	speak( __( 'The AI changed the document.', 'mark-bricks' ) );
}
