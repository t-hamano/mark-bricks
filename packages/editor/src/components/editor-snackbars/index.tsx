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

// Shows the snackbar notices that the block editor creates, such as the one
// for blocks copied or cut to the clipboard.
export function EditorSnackbars() {
	const notices = useSelect(
		( select ) => select( noticesStore ).getNotices(),
		[]
	);
	const { removeNotice } = useDispatch( noticesStore );
	const snackbarNotices = notices
		.filter( ( { type } ) => type === 'snackbar' )
		.slice( -MAX_VISIBLE_NOTICES );

	return (
		<SnackbarList
			notices={ snackbarNotices }
			className="editor-snackbars"
			onRemove={ removeNotice }
		/>
	);
}
