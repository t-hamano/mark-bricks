/**
 * External dependencies
 */
import {
	forwardRef,
	lazy,
	Suspense,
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
import { IconButton, Stack } from '@wordpress/ui';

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

export type { EditorHandle, EditorStyles };

const TextEditor = lazy( async () => ( {
	default: ( await import( '../text-editor' ) ).TextEditor,
} ) );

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
				<Suspense fallback={ null }>
					<TextEditor
						content={ content }
						onChange={ onChange }
						settings={ settings?.codeEditor }
					/>
				</Suspense>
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
