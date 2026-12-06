/**
 * External dependencies
 */
import { isMarpDocument } from '@mark-bricks/editor/marp';

/**
 * WordPress dependencies
 */
import { useSelect } from '@wordpress/data';
import { __ } from '@wordpress/i18n';
import { drawerRight } from '@wordpress/icons';
import { IconButton } from '@wordpress/ui';

/**
 * Internal dependencies
 */
import {
	setSlidePreviewShown,
	useSlidePreviewShown,
} from '../../preview/visibility';
import tabsStore from '../../store';

export default function SlidePreviewToggle() {
	const isActiveTabMarp = useSelect( ( select ) => {
		const { getTabs, getActiveTabId } = select( tabsStore );
		const activeTab = getTabs().find( ( t ) => t.id === getActiveTabId() );
		return isMarpDocument( activeTab?.content ?? '' );
	}, [] );
	const isSlidePreviewShown = useSlidePreviewShown();

	if ( ! isActiveTabMarp ) {
		return null;
	}

	return (
		<IconButton
			icon={ drawerRight }
			label={ __( 'Preview Slides', 'mark-bricks' ) }
			variant="minimal"
			tone="neutral"
			size="compact"
			onClick={ () => setSlidePreviewShown( ! isSlidePreviewShown ) }
			aria-pressed={ isSlidePreviewShown }
		/>
	);
}
