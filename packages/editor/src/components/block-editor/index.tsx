/**
 * External dependencies
 */
import {
	forwardRef,
	type CSSProperties,
	type ForwardedRef,
	type ReactNode,
} from 'react';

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
import type { Platform } from '../../platform';

export type { EditorHandle, EditorStyles };

type Props = {
	content: string;
	onChange: ( content: string ) => void;
	settings?: {
		showListViewByDefault?: boolean;
		showBlockBreadcrumbs?: boolean;
		showUndoRedo?: boolean;
		fixedToolbar?: boolean;
		focusMode?: boolean;
		spellCheck?: boolean;
	};
	headerActionsRight?: ReactNode;
	editorStyles?: EditorStyles;
	style?: CSSProperties;
	platform?: Partial< Platform >;
	onRendered?: ( canvas: HTMLElement ) => void;
	onSelectedLineChange?: ( line: number | null ) => void;
};

function UnforwardedBlockEditor(
	{
		content,
		onChange,
		settings,
		headerActionsRight,
		editorStyles,
		style,
		platform,
		onRendered,
		onSelectedLineChange,
	}: Props,
	ref: ForwardedRef< EditorHandle >
) {
	const contentStyles = useContentStyles( editorStyles );

	return (
		<EditorShell
			ref={ ref }
			content={ content }
			onChange={ onChange }
			editorMode="visual"
			settings={ settings }
			headerActionsRight={ headerActionsRight }
			style={ style }
			platform={ platform }
			onSelectedLineChange={ onSelectedLineChange }
		>
			<EditorCanvas
				styles={ contentStyles }
				spellCheck={ !! settings?.spellCheck }
				onRendered={ onRendered }
			/>
		</EditorShell>
	);
}

export const BlockEditor = forwardRef( UnforwardedBlockEditor );
