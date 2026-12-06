/**
 * External dependencies
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { getName, getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import {
	Editor,
	EditorThemeProvider,
	inspectCodePreviews,
	type CodeEditorSettings,
	type EditorHandle,
	type EditorStyles,
	type EditorThemePreference,
} from '@mark-bricks/editor';
import { isMarpDocument } from '@mark-bricks/editor/marp';

/**
 * WordPress dependencies
 */
import { useDispatch, useSelect } from '@wordpress/data';
import { store as preferencesStore } from '@wordpress/preferences';
import { Stack, useEnableWpCompatOverlaySlot } from '@wordpress/ui';

/**
 * Internal dependencies
 */
import AboutModal from '../about-modal';
import DirtyConfirmDialog from '../dirty-confirm-dialog';
import ReloadPromptDialog from '../reload-prompt-dialog';
import EditorPlaceholder from '../editor-placeholder';
import HeaderActions from '../header-actions';
import KeyboardShortcutsModal from '../keyboard-shortcuts-modal';
import PreferencesModal from '../preferences-modal';
import SlidePreview from '../slide-preview';
import SlidePreviewToggle from '../slide-preview-toggle';
import Tabbar from '../tabbar';
import useAppCloseGuard from '../../hooks/use-app-close-guard';
import useAutoUpdater from '../../hooks/use-auto-updater';
import useDocumentChangeEvents from '../../hooks/use-document-change-events';
import useEditorFlush from '../../hooks/use-editor-flush';
import useFileOpenEvents from '../../hooks/use-file-open-events';
import useHasApiKey from '../../hooks/use-has-api-key';
import usePreviewSync from '../../hooks/use-preview-sync';
import useShortcuts from '../../hooks/use-shortcuts';
import useWindowTitle from '../../hooks/use-window-title';
import { aiPlatform } from '../../ai/platform';
import { createPlatform } from '../../platform';
import {
	useSlidePreviewPlacement,
	useSlidePreviewShown,
} from '../../preview/visibility';
import tabsStore from '../../store';
import './style.scss';

export function App() {
	// Portals @wordpress/ui overlays into a body-level slot that stacks above
	// @wordpress/components overlays. Required while both libraries coexist.
	useEnableWpCompatOverlaySlot();

	useShortcuts();
	useAutoUpdater();
	useFileOpenEvents();
	useDocumentChangeEvents();

	const [ appName, setAppName ] = useState< string >( '' );
	const [ appVersion, setAppVersion ] = useState< string >( '' );
	const [ editorMode, setEditorMode ] = useState< 'visual' | 'text' >(
		'visual'
	);

	// The slide preview's share of the width, in percent, of each tab that
	// the user resized it in. It lasts while the tab is open: another tab, or
	// a file opened again, starts at half.
	const [ slidePreviewSizes, setSlidePreviewSizes ] = useState<
		Record< string, number >
	>( {} );

	const editorRef = useRef< EditorHandle >( null );

	useEditorFlush( editorRef );

	useEffect( () => {
		getName().then( setAppName );
		getVersion().then( setAppVersion );
	}, [] );

	const {
		activeTab,
		tabs,
		pendingCloseId,
		showListViewByDefault,
		showBlockBreadcrumbs,
		fixedToolbar,
		focusMode,
		spellCheck,
		editorTheme,
		editorStyles,
		codeEditor,
	} = useSelect( ( select ) => {
		const { getTabs, getActiveTabId, getPendingCloseId } =
			select( tabsStore );
		const { get } = select( preferencesStore );
		const all = getTabs();
		const activeId = getActiveTabId();
		return {
			activeTab: all.find( ( t ) => t.id === activeId ),
			tabs: all,
			pendingCloseId: getPendingCloseId(),
			showListViewByDefault: !! get( 'core', 'showListViewByDefault' ),
			showBlockBreadcrumbs: !! get( 'core', 'showBlockBreadcrumbs' ),
			fixedToolbar: !! get( 'core', 'fixedToolbar' ),
			focusMode: !! get( 'core', 'focusMode' ),
			spellCheck: !! get( 'mark-bricks', 'spellCheck' ),
			editorTheme: get( 'mark-bricks', 'editorTheme' ) as
				EditorThemePreference | undefined,
			editorStyles: get( 'mark-bricks', 'editorStyles' ) as
				EditorStyles | undefined,
			codeEditor: get( 'mark-bricks', 'codeEditor' ) as
				CodeEditorSettings | undefined,
		};
	}, [] );

	const { setTabContent, setTabDirty } = useDispatch( tabsStore );
	const showSlidePreview = useSlidePreviewShown();
	const slidePreviewPlacement = useSlidePreviewPlacement();

	// Relative image paths resolve against the active document's folder, so
	// the platform changes with it (e.g. when an untitled tab is saved). The
	// AI assistant is added here, so that the preview window, which also
	// uses the platform, does not load it. It is left out until an API key is
	// saved, so that the editor shows no AI Assistant button.
	const filePath = activeTab?.filePath;
	const hasApiKey = useHasApiKey();
	const platform = useMemo(
		() => ( {
			...createPlatform( filePath ),
			ai: hasApiKey ? aiPlatform : undefined,
		} ),
		[ filePath, hasApiKey ]
	);

	useWindowTitle( activeTab );
	useAppCloseGuard( { tabs, pendingCloseId } );
	const { frameRef, onSelectedLineChange, isSlideMode } = usePreviewSync(
		activeTab,
		editorRef,
		showSlidePreview,
		slidePreviewPlacement
	);
	const isMarp = isMarpDocument( activeTab?.content ?? '' );

	return (
		<EditorThemeProvider theme={ editorTheme ?? 'system' }>
			<Stack className="app" direction="column">
				{ tabs.length > 0 && <Tabbar /> }
				{ tabs.length === 0 || ! activeTab ? (
					<EditorPlaceholder />
				) : (
					<Editor
						key={ activeTab.id }
						ref={ editorRef }
						content={ activeTab.content }
						onChange={ ( content ) => {
							setTabContent( activeTab.id, content );
							setTabDirty( activeTab.id, true );
						} }
						editorMode={ editorMode }
						onEditorModeChange={ setEditorMode }
						settings={ {
							showListViewByDefault,
							showBlockBreadcrumbs,
							fixedToolbar,
							focusMode,
							spellCheck,
							codeEditor,
						} }
						editorStyles={ editorStyles }
						platform={ platform }
						onSelectedLineChange={ onSelectedLineChange }
						sidePanel={
							showSlidePreview &&
							slidePreviewPlacement === 'panel' &&
							isMarp && (
								<SlidePreview
									frameRef={ frameRef }
									isSlideMode={ isSlideMode }
								/>
							)
						}
						sidePanelSize={ slidePreviewSizes[ activeTab.id ] }
						onSidePanelSizeChange={ ( size ) =>
							setSlidePreviewSizes( ( sizes ) => ( {
								...sizes,
								[ activeTab.id ]: size,
							} ) )
						}
						headerActionsLeft={ <SlidePreviewToggle /> }
						headerActionsRight={
							<HeaderActions
								editorMode={ editorMode }
								onEditorModeChange={ setEditorMode }
							/>
						}
						onRendered={ ( canvas ) => {
							const path = activeTab.filePath;
							if ( path ) {
								void inspectCodePreviews( canvas ).then(
									( previews ) =>
										invoke( 'report_rendered', {
											path,
											previews,
										} )
								);
							}
						} }
					/>
				) }
				<DirtyConfirmDialog />
				<ReloadPromptDialog />
				<PreferencesModal />
				<AboutModal name={ appName } version={ appVersion } />
				<KeyboardShortcutsModal />
			</Stack>
		</EditorThemeProvider>
	);
}
