/**
 * WordPress dependencies
 */
import {
	BlockControls,
	useBlockProps,
	store as blockEditorStore,
} from '@wordpress/block-editor';
import { getBlockContent, type Block } from '@wordpress/blocks';
import { Dropdown, ToolbarButton } from '@wordpress/components';
import { useDispatch, useRegistry, useSelect } from '@wordpress/data';
import { useEffect, useRef } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import { cog } from '@wordpress/icons';

/**
 * Internal dependencies
 */
import type { BlockEditProps } from '../types';
import { useCodeMirror } from '../hooks/use-code-mirror';
import { useFrontMatter } from '../../components/front-matter-editor/context';
import {
	getFrontMatterValue,
	isMarpFrontMatter,
} from '../../converter/front-matter';
import { MarpDirectiveSettings } from './marp-directive-settings';
import { getHtmlContent, trimLineBreaks } from './content';

export default function Edit( {
	clientId,
	insertBlocksAfter,
}: BlockEditProps ) {
	const registry = useRegistry();

	// The markup lives in the block's `innerContent`, not in an attribute,
	// as in the Custom HTML block of WordPress, so copied blocks keep it.
	// Like WordPress, keep it as parsed, with the line breaks around it, and
	// strip those when showing it.
	const { content, previousBlockClientId, nextBlockClientId } = useSelect(
		( select ) => {
			const store = select( blockEditorStore );
			const block = store.getBlock( clientId );
			return {
				content: block ? getHtmlContent( block ) : '',
				previousBlockClientId:
					store.getPreviousBlockClientId( clientId ),
				nextBlockClientId: store.getNextBlockClientId( clientId ),
			};
		},
		[ clientId ]
	);

	const {
		selectBlock,
		updateBlock,
		replaceInnerBlocks,
		__unstableMarkNextChangeAsNotPersistent: markNextChangeAsNotPersistent,
	} = useDispatch( blockEditorStore );

	// A block pasted from the WordPress block editor may nest blocks in its
	// markup. Inner blocks are neither shown here nor written to Markdown, so
	// fold them into the markup as serialized blocks, as part of the change
	// that added the block.
	useEffect( () => {
		const block: Block | null = registry
			.select( blockEditorStore )
			.getBlock( clientId );
		if (
			! block ||
			( block.innerBlocks.length === 0 &&
				! block.innerContent?.includes( null ) )
		) {
			return;
		}
		registry.batch( () => {
			markNextChangeAsNotPersistent();
			updateBlock( clientId, {
				innerContent: [ getBlockContent( block ) ],
			} );
			if ( block.innerBlocks.length ) {
				markNextChangeAsNotPersistent();
				replaceInnerBlocks( clientId, [], false );
			}
		} );
		// Only blocks as they arrive need folding; edits keep them flat.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [] );

	// `updateBlock` makes every call its own undo step, unlike attribute
	// updates, which merge while the same attribute keeps changing. Merge
	// typing the same way: a change follows on from the last one when no
	// other block change came in between.
	const lastBlocksRef = useRef< Block[] | null >( null );
	const setContent = ( nextContent: string, { merge = false } = {} ) => {
		const { getBlocks } = registry.select( blockEditorStore );
		if ( merge && lastBlocksRef.current === getBlocks() ) {
			markNextChangeAsNotPersistent();
		}
		updateBlock( clientId, { innerContent: [ nextContent ] } );
		lastBlocksRef.current = merge ? getBlocks() : null;
	};

	const containerRef = useCodeMirror( {
		text: content,
		normalize: trimLineBreaks,
		language: 'html',
		placeholder: __( 'Write HTML…', 'mark-bricks' ),
		handlers: {
			previousBlockClientId,
			nextBlockClientId,
			insertBlocksAfter,
			selectBlock,
			onChange: ( nextContent ) =>
				setContent( nextContent, { merge: true } ),
		},
	} );

	const blockProps = useBlockProps( { ref: containerRef } );

	// In a Marp slide deck, an HTML comment sets directives of the slide,
	// such as `<!-- _class: lead -->`, so they can be set from a form.
	const { frontMatter } = useFrontMatter();
	const isMarp = isMarpFrontMatter( frontMatter );
	const theme = getFrontMatterValue( frontMatter, 'theme' ) ?? 'default';

	return (
		<>
			{ isMarp && (
				<BlockControls group="block">
					<Dropdown
						popoverProps={ { placement: 'bottom-start' } }
						renderToggle={ ( { isOpen, onToggle } ) => (
							<ToolbarButton
								icon={ cog }
								title={ __(
									'Marp slide settings',
									'mark-bricks'
								) }
								onClick={ onToggle }
								aria-expanded={ isOpen }
								aria-haspopup="true"
							/>
						) }
						renderContent={ () => (
							<MarpDirectiveSettings
								content={ trimLineBreaks( content ) }
								theme={ theme }
								onChange={ ( next ) => setContent( next ) }
							/>
						) }
					/>
				</BlockControls>
			) }
			<div { ...blockProps } />
		</>
	);
}
