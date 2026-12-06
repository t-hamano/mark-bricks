/**
 * External dependencies
 */
import { useEffect, useMemo, useRef } from 'react';

/**
 * WordPress dependencies
 */
import { SnackbarList } from '@wordpress/components';
import { useDispatch, useSelect } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';

/**
 * Internal dependencies
 */
import './style.scss';

// The most snackbars shown at once, the newest ones, as in the WordPress
// editor.
const MAX_VISIBLE_NOTICES = 3;

// How long a snackbar stays, in milliseconds. Shorter than the 6 seconds that
// `Snackbar` waits by itself, so this timer removes it first.
const NOTICE_TIMEOUT = 3000;

// Shows the snackbar notices that the block editor creates, such as the one
// for blocks copied or cut to the clipboard.
export function EditorSnackbars() {
	const notices = useSelect(
		( select ) => select( noticesStore ).getNotices(),
		[]
	);
	const { removeNotice } = useDispatch( noticesStore );
	const snackbarNotices = useMemo(
		() => notices.filter( ( { type } ) => type === 'snackbar' ),
		[ notices ]
	);
	const visibleNotices = useMemo(
		() => snackbarNotices.slice( -MAX_VISIBLE_NOTICES ),
		[ snackbarNotices ]
	);

	const timeouts = useRef( new Map< string, number >() );

	useEffect( () => {
		// Notices beyond the newest ones are never shown, so drop them
		// rather than letting them show up later.
		snackbarNotices
			.slice( 0, -MAX_VISIBLE_NOTICES )
			.forEach( ( { id } ) => removeNotice( id ) );

		const ids = new Set( snackbarNotices.map( ( { id } ) => id ) );
		timeouts.current.forEach( ( handle, id ) => {
			if ( ! ids.has( id ) ) {
				window.clearTimeout( handle );
				timeouts.current.delete( id );
			}
		} );
		visibleNotices.forEach( ( { id } ) => {
			if ( ! timeouts.current.has( id ) ) {
				timeouts.current.set(
					id,
					window.setTimeout(
						() => removeNotice( id ),
						NOTICE_TIMEOUT
					)
				);
			}
		} );
	}, [ snackbarNotices, visibleNotices, removeNotice ] );

	useEffect( () => {
		const handles = timeouts.current;
		return () => {
			handles.forEach( ( handle ) => window.clearTimeout( handle ) );
			handles.clear();
		};
	}, [] );

	return (
		<SnackbarList
			notices={ visibleNotices }
			className="editor-snackbars"
			onRemove={ removeNotice }
		/>
	);
}
