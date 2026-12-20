// @vitest-environment jsdom

/**
 * External dependencies
 */
import { EditorView } from '@codemirror/view';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Internal dependencies
 */
import { useCodeMirror } from './use-code-mirror';

vi.mock( '@wordpress/blocks', () => ( {
	createBlock: () => ( {} ),
	getDefaultBlockName: () => null,
} ) );
vi.mock( '@wordpress/block-editor', () => ( { store: {} } ) );

(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
 ).IS_REACT_ACT_ENVIRONMENT = true;

function CodeEditor( {
	text,
	onChange,
}: {
	text: string;
	onChange: ( text: string ) => void;
} ) {
	const ref = useCodeMirror( {
		text,
		language: 'yaml',
		handlers: {
			previousBlockClientId: null,
			nextBlockClientId: null,
			insertBlocksAfter: undefined,
			selectBlock: () => {},
			onChange,
		},
	} );
	return <div ref={ ref } />;
}

describe( 'useCodeMirror', () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach( () => {
		container = document.createElement( 'div' );
		document.body.appendChild( container );
		root = createRoot( container );
	} );

	afterEach( () => {
		act( () => root.unmount() );
		container.remove();
	} );

	function getView(): EditorView {
		const dom = container.querySelector< HTMLElement >( '.cm-editor' );
		const view = dom ? EditorView.findFromDOM( dom ) : null;
		if ( ! view ) {
			throw new Error( 'No editor' );
		}
		return view;
	}

	function pressKey( view: EditorView, init: KeyboardEventInit ) {
		view.contentDOM.dispatchEvent(
			new KeyboardEvent( 'keydown', {
				bubbles: true,
				cancelable: true,
				...init,
			} )
		);
	}

	it( 'leaves undo and redo to the editor history', () => {
		const onChange = vi.fn();
		act( () =>
			root.render(
				<CodeEditor text="title: hello" onChange={ onChange } />
			)
		);
		const view = getView();
		act( () => {
			view.dispatch( {
				changes: { from: view.state.doc.length, insert: 'A' },
				userEvent: 'input.type',
			} );
		} );
		expect( onChange ).toHaveBeenCalledTimes( 1 );

		act( () => {
			pressKey( view, { key: 'z', ctrlKey: true } );
			pressKey( view, { key: 'z', metaKey: true } );
			pressKey( view, { key: 'z', ctrlKey: true, shiftKey: true } );
			pressKey( view, { key: 'y', ctrlKey: true } );
		} );
		// Undoing here as well would change the document, which reaches the
		// editor history as a new edit.
		expect( view.state.doc.toString() ).toBe( 'title: helloA' );
		expect( onChange ).toHaveBeenCalledTimes( 1 );
	} );

	it( 'shows content changed by the editor history', () => {
		const onChange = vi.fn();
		act( () =>
			root.render(
				<CodeEditor text="title: helloA" onChange={ onChange } />
			)
		);
		act( () =>
			root.render(
				<CodeEditor text="title: hello" onChange={ onChange } />
			)
		);
		expect( getView().state.doc.toString() ).toBe( 'title: hello' );
		expect( onChange ).not.toHaveBeenCalled();
	} );
} );
