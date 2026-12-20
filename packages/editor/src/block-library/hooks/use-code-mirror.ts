/**
 * External dependencies
 */
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
	defaultHighlightStyle,
	LanguageDescription,
	syntaxHighlighting,
} from '@codemirror/language';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { useEffect, useRef, useState } from 'react';

/**
 * WordPress dependencies
 */
import { store as blockEditorStore } from '@wordpress/block-editor';
import { createBlock, getDefaultBlockName } from '@wordpress/blocks';
import { useRegistry } from '@wordpress/data';

/**
 * Internal dependencies
 */
import type { BlockEditProps } from '../types';
import { CODE_LANGUAGES } from './code-languages';
import { useEditorTheme } from '../../components/editor-theme-provider';

/**
 * Marks a transaction that syncs content changed outside the editor, so it is
 * not reported back through `onChange`.
 */
const externalSync = Annotation.define< boolean >();

const lightTheme = syntaxHighlighting( defaultHighlightStyle, {
	fallback: true,
} );

type Props = {
	text: string;
	language: string;
	placeholder?: string;
	/**
	 * Maps `text` to the document shown. Content that maps to the same
	 * document counts as unchanged, so differences it removes are kept as
	 * typed rather than overwritten.
	 */
	normalize?: ( text: string ) => string;
	handlers: {
		previousBlockClientId: string | null;
		nextBlockClientId: string | null;
		insertBlocksAfter: BlockEditProps[ 'insertBlocksAfter' ];
		selectBlock: ( clientId: string, initialPosition?: 0 | -1 ) => void;
		onChange: ( text: string ) => void;
	};
};

/**
 * Manages the CodeMirror editor lifecycle for code-like blocks: creates the
 * instance on mount, syncs external content changes, and loads syntax
 * highlighting for the current language.
 *
 * @param props             The hook props.
 * @param props.text        The plain-text document content.
 * @param props.language    The language name to highlight.
 * @param props.placeholder The text shown while the document is empty.
 * @param props.normalize   Maps the content to the document shown.
 * @param props.handlers    Editor callbacks read fresh on each keypress.
 * @return The ref callback to attach to the editor container element.
 */
export function useCodeMirror( {
	text,
	language,
	placeholder: placeholderText,
	normalize = ( value ) => value,
	handlers,
}: Props ) {
	const [ container, setContainer ] = useState< HTMLElement | null >( null );
	const viewRef = useRef< EditorView | null >( null );
	const languageConf = useRef( new Compartment() );
	const themeConf = useRef( new Compartment() );
	const theme = useEditorTheme();
	const initialTheme = useRef( theme );
	const registry = useRegistry();

	// The CodeMirror keymap and update listener are created once on mount,
	// so values they need are read fresh through a ref.
	const handlersRef = useRef( handlers );
	handlersRef.current = handlers;

	useEffect( () => {
		const parent = container;
		if ( ! parent ) {
			return;
		}

		// Exits the block when the caret is on the topmost / bottommost visual
		// line. coordsAtPos reports on-screen positions, so word-wrapped lines
		// are handled correctly: the caret shares the document edge's vertical
		// offset only when it sits on the edge visual line.
		const exitBlock =
			( forward: boolean ) =>
			( view: EditorView ): boolean => {
				const range = view.state.selection.main;
				if ( ! range.empty ) {
					return false;
				}
				const caret = view.coordsAtPos( range.head );
				if ( ! caret ) {
					return false;
				}
				const currentHandlers = handlersRef.current;

				if ( ! forward ) {
					const start = view.coordsAtPos( 0 );
					if (
						! start ||
						caret.top !== start.top ||
						! currentHandlers.previousBlockClientId
					) {
						return false;
					}
					currentHandlers.selectBlock(
						currentHandlers.previousBlockClientId,
						-1
					);
					return true;
				}

				const end = view.coordsAtPos( view.state.doc.length );
				if ( ! end || caret.bottom !== end.bottom ) {
					return false;
				}
				if ( currentHandlers.nextBlockClientId ) {
					currentHandlers.selectBlock(
						currentHandlers.nextBlockClientId,
						0
					);
					return true;
				}
				const defaultBlockName = getDefaultBlockName();
				if ( ! defaultBlockName ) {
					return false;
				}
				currentHandlers.insertBlocksAfter?.( [
					createBlock( defaultBlockName ),
				] );
				return true;
			};

		// While blocks are multi-selected, the browser can still put the
		// caret in the editor, such as when the selection starts with this
		// block (#408). A copy or cut there should take the blocks, as
		// anywhere else in the block editor, not the line with the caret,
		// which the editor copies when nothing is selected in it. The block
		// editor only handles clipboard events no one has handled yet, so
		// hand it the event's own copy, one that does not pass through the
		// editor, and put the data it sets on the clipboard.
		const handleClipboard = (
			event: ClipboardEvent,
			view: EditorView
		): boolean => {
			if (
				! event.clipboardData ||
				! registry.select( blockEditorStore ).hasMultiSelection()
			) {
				return false;
			}
			const blockEvent = new ClipboardEvent( event.type, {
				bubbles: true,
				cancelable: true,
				clipboardData: new DataTransfer(),
			} );
			const { clipboardData } = blockEvent;
			if ( ! clipboardData ) {
				return false;
			}
			view.dom.dispatchEvent( blockEvent );
			if ( ! blockEvent.defaultPrevented ) {
				return false;
			}
			for ( const type of clipboardData.types ) {
				event.clipboardData.setData(
					type,
					clipboardData.getData( type )
				);
			}
			return true;
		};

		const view = new EditorView( {
			parent,
			state: EditorState.create( {
				doc: normalize( text ),
				// No history of its own: undo and redo go through the
				// editor's history, whose shortcuts also handle the keys
				// pressed here. With both, one press undid twice, and the
				// two steps undid each other.
				extensions: [
					EditorView.lineWrapping,
					...( placeholderText
						? [ placeholder( placeholderText ) ]
						: [] ),
					themeConf.current.of(
						initialTheme.current === 'dark' ? oneDark : lightTheme
					),
					languageConf.current.of( [] ),
					keymap.of( [
						{ key: 'ArrowUp', run: exitBlock( false ) },
						{ key: 'ArrowDown', run: exitBlock( true ) },
						indentWithTab,
						...defaultKeymap,
					] ),
					EditorView.domEventHandlers( {
						copy: handleClipboard,
						cut: handleClipboard,
					} ),
					EditorView.updateListener.of( ( update ) => {
						if (
							update.docChanged &&
							! update.transactions.some( ( transaction ) =>
								transaction.annotation( externalSync )
							)
						) {
							handlersRef.current.onChange(
								update.state.doc.toString()
							);
						}
					} ),
				],
			} ),
		} );
		viewRef.current = view;

		return () => {
			view.destroy();
			viewRef.current = null;
		};
		// `text` seeds the document each time the editor is created; later
		// changes are synced by the effect below.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ container, registry ] );

	// Reconfigure appearance without recreating the document, selection, or history.
	useEffect( () => {
		viewRef.current?.dispatch( {
			effects: themeConf.current.reconfigure(
				theme === 'dark' ? oneDark : lightTheme
			),
		} );
	}, [ theme, container ] );

	// Sync content changed outside the editor (undo/redo, markdown re-import).
	useEffect( () => {
		const view = viewRef.current;
		if ( ! view ) {
			return;
		}
		const current = view.state.doc.toString();
		const next = normalize( text );
		if ( normalize( current ) !== next ) {
			view.dispatch( {
				changes: { from: 0, to: current.length, insert: next },
				annotations: externalSync.of( true ),
			} );
		}
		// `normalize` is expected to be a stable function.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ text ] );

	// Load and apply the syntax highlighting for the current language.
	useEffect( () => {
		const view = viewRef.current;
		if ( ! view ) {
			return;
		}
		const description = LanguageDescription.matchLanguageName(
			CODE_LANGUAGES,
			language,
			true
		);
		if ( ! description ) {
			view.dispatch( {
				effects: languageConf.current.reconfigure( [] ),
			} );
			return;
		}
		let cancelled = false;
		description.load().then( ( support ) => {
			if ( ! cancelled ) {
				view.dispatch( {
					effects: languageConf.current.reconfigure( support ),
				} );
			}
		} );
		return () => {
			cancelled = true;
		};
	}, [ language, container ] );

	return setContainer;
}
