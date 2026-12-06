// @vitest-environment jsdom

/**
 * External dependencies
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Internal dependencies
 */
import {
	BLOCK_HIGHLIGHT_CLASS_NAME,
	HIGHLIGHT_DURATION,
	highlightBlocks,
} from './highlight-changes';

const { speak } = vi.hoisted( () => ( { speak: vi.fn() } ) );
vi.mock( '@wordpress/a11y', () => ( { speak } ) );

describe( 'highlightBlocks', () => {
	let element: HTMLElement;

	beforeEach( () => {
		vi.useFakeTimers();
		vi.stubGlobal( 'requestAnimationFrame', ( frame: () => void ) => {
			frame();
			return 0;
		} );
		speak.mockClear();
		element = document.createElement( 'div' );
		element.id = 'block-one';
		element.scrollIntoView = vi.fn();
		document.body.append( element );
	} );

	afterEach( () => {
		element.remove();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	} );

	it( 'highlights the blocks for a moment, and announces them', () => {
		highlightBlocks( [ 'one', 'missing' ] );
		expect( element.classList ).toContain( BLOCK_HIGHLIGHT_CLASS_NAME );
		expect( speak ).toHaveBeenCalledWith( 'The AI changed 2 blocks.' );
		vi.advanceTimersByTime( HIGHLIGHT_DURATION );
		expect( element.classList ).not.toContain( BLOCK_HIGHLIGHT_CLASS_NAME );
	} );

	it( 'keeps a block highlighted again for the full time', () => {
		highlightBlocks( [ 'one' ] );
		vi.advanceTimersByTime( HIGHLIGHT_DURATION / 2 );
		highlightBlocks( [ 'one' ] );
		vi.advanceTimersByTime( HIGHLIGHT_DURATION / 2 );
		expect( element.classList ).toContain( BLOCK_HIGHLIGHT_CLASS_NAME );
		vi.advanceTimersByTime( HIGHLIGHT_DURATION / 2 );
		expect( element.classList ).not.toContain( BLOCK_HIGHLIGHT_CLASS_NAME );
	} );

	it( 'scrolls to the first block when it is outside the view', () => {
		element.getBoundingClientRect = () =>
			( { top: 5000, bottom: 5100 } ) as DOMRect;
		highlightBlocks( [ 'one' ] );
		expect( element.scrollIntoView ).toHaveBeenCalled();
	} );

	it( 'announces a change without blocks', () => {
		highlightBlocks( [] );
		expect( speak ).toHaveBeenCalledWith( 'The AI changed the document.' );
	} );
} );
