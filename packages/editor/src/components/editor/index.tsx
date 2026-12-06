/**
 * External dependencies
 */
import {
	forwardRef,
	useEffect,
	useState,
	type ComponentProps,
	type CSSProperties,
	type Dispatch,
	type ForwardedRef,
	type ReactNode,
	type SetStateAction,
} from 'react';

/**
 * WordPress dependencies
 */
import { __ } from '@wordpress/i18n';
import { code } from '@wordpress/icons';
import { IconButton, Spinner, Stack } from '@wordpress/ui';

/**
 * Internal dependencies
 */
import {
	EditorShell,
	useContentStyles,
	type EditorHandle,
	type EditorStyles,
} from '../editor-shell';
import { EditorCanvas } from '../editor-canvas';
import { useKeyboardShortcut } from '../keyboard-shortcuts/hooks';
import type { CodeEditorSettings } from '../text-editor';
import type { Platform } from '../../platform';
import './style.scss';

export type { EditorHandle, EditorStyles };

type TextEditorModule = typeof import( '../text-editor' );

// The code editor bundles Monaco, which takes a noticeable moment to load.
// Load it on demand so it doesn't delay the first render, and fetch it once
// the browser is idle so the first switch to the code editor is instant.
let textEditorModule: TextEditorModule | undefined;
let textEditorModulePromise: Promise< TextEditorModule > | undefined;
function loadTextEditor() {
	textEditorModulePromise ??= import( '../text-editor' ).then(
		( module ) => ( textEditorModule = module ),
		( error ) => {
			// Forget the failed load so the next attempt can retry it.
			textEditorModulePromise = undefined;
			throw error;
		}
	);
	return textEditorModulePromise;
}

function usePreloadTextEditor() {
	useEffect( () => {
		const preload = () => void loadTextEditor().catch( () => {} );
		// Some WebViews, such as Safari's, lack `requestIdleCallback`.
		if ( typeof window.requestIdleCallback === 'function' ) {
			const id = window.requestIdleCallback( preload, {
				timeout: 5000,
			} );
			return () => window.cancelIdleCallback( id );
		}
		const id = window.setTimeout( preload, 2000 );
		return () => window.clearTimeout( id );
	}, [] );
}

// Not `React.lazy`: after showing a Suspense fallback, React holds back the
// loaded content for 300ms, which would delay even an already loaded editor.
function LazyTextEditor(
	props: ComponentProps< TextEditorModule[ 'TextEditor' ] >
) {
	const [ module, setModule ] = useState( () => textEditorModule );
	const [ error, setError ] = useState< { reason: unknown } >();

	useEffect( () => {
		if ( module ) {
			return;
		}
		let canceled = false;
		loadTextEditor().then(
			( loaded ) => ! canceled && setModule( loaded ),
			( reason ) => ! canceled && setError( { reason } )
		);
		return () => {
			canceled = true;
		};
	}, [ module ] );

	if ( error ) {
		throw error.reason;
	}

	if ( ! module ) {
		return (
			<Stack
				className="editor__text-editor-loading"
				align="center"
				justify="center"
			>
				<Spinner
					role="status"
					aria-label={ __(
						'Loading the code editor…',
						'mark-bricks'
					) }
				/>
			</Stack>
		);
	}

	return <module.TextEditor { ...props } />;
}

type Props = {
	content: string;
	onChange: ( content: string ) => void;
	editorMode?: 'visual' | 'text';
	onEditorModeChange?: Dispatch< SetStateAction< 'visual' | 'text' > >;
	settings?: {
		showListViewByDefault?: boolean;
		showBlockBreadcrumbs?: boolean;
		showUndoRedo?: boolean;
		fixedToolbar?: boolean;
		focusMode?: boolean;
		spellCheck?: boolean;
		codeEditor?: Partial< CodeEditorSettings >;
	};
	headerActionsLeft?: ReactNode;
	headerActionsRight?: ReactNode;
	sidePanel?: ReactNode;
	sidePanelSize?: number;
	onSidePanelSizeChange?: ( size: number ) => void;
	editorStyles?: EditorStyles;
	style?: CSSProperties;
	platform?: Partial< Platform >;
	onRendered?: ( canvas: HTMLElement ) => void;
	onSelectedLineChange?: ( line: number | null ) => void;
};

// The full authoring experience: block editor and code editor, switchable
// via `editorMode` without losing undo history or block state. Consumers
// that only need the block editor should use `BlockEditor` instead, which
// doesn't pull the code editor into their bundle.
function UnforwardedEditor(
	{
		content,
		onChange,
		editorMode = 'visual',
		onEditorModeChange,
		settings,
		headerActionsLeft,
		headerActionsRight,
		sidePanel,
		sidePanelSize,
		onSidePanelSizeChange,
		editorStyles,
		style,
		platform,
		onRendered,
		onSelectedLineChange,
	}: Props,
	ref: ForwardedRef< EditorHandle >
) {
	const contentStyles = useContentStyles( editorStyles );
	const toggleModeShortcut = useKeyboardShortcut( 'mark-bricks/toggle-mode' );
	usePreloadTextEditor();

	return (
		<EditorShell
			ref={ ref }
			content={ content }
			onChange={ onChange }
			editorMode={ editorMode }
			onEditorModeChange={ onEditorModeChange }
			settings={ settings }
			style={ style }
			platform={ platform }
			onSelectedLineChange={ onSelectedLineChange }
			sidePanel={ sidePanel }
			sidePanelSize={ sidePanelSize }
			onSidePanelSizeChange={ onSidePanelSizeChange }
			headerActionsLeft={
				<Stack direction="row" align="center" gap="sm">
					<IconButton
						icon={ code }
						label={ __( 'Code editor', 'mark-bricks' ) }
						shortcut={ toggleModeShortcut }
						variant="minimal"
						tone="neutral"
						size="compact"
						onClick={ () =>
							onEditorModeChange?.( ( mode ) =>
								mode === 'text' ? 'visual' : 'text'
							)
						}
						aria-pressed={ editorMode === 'text' }
					/>
					{ headerActionsLeft }
				</Stack>
			}
			headerActionsRight={ headerActionsRight }
		>
			{ editorMode === 'text' ? (
				<LazyTextEditor
					content={ content }
					onChange={ onChange }
					settings={ settings?.codeEditor }
				/>
			) : (
				<EditorCanvas
					styles={ contentStyles }
					spellCheck={ !! settings?.spellCheck }
					onRendered={ onRendered }
				/>
			) }
		</EditorShell>
	);
}

export const Editor = forwardRef( UnforwardedEditor );
