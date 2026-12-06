/**
 * WordPress dependencies
 */
import type { Block } from '@wordpress/blocks';

/**
 * Returns the HTML of a `core/html` block.
 *
 * The Custom HTML block keeps its markup in the block's `innerContent`, the
 * static fragments between its comment delimiters, rather than in an
 * attribute. `null` entries mark where inner blocks sit; this editor flattens
 * those into the markup (see `Edit`), so only the string fragments count.
 *
 * @param block `core/html` block.
 * @return The block's HTML.
 */
export function getHtmlContent( block: Pick< Block, 'innerContent' > ): string {
	return ( block.innerContent ?? [] )
		.filter( ( fragment ) => typeof fragment === 'string' )
		.join( '' );
}

/**
 * Strips the line breaks around the markup of a `core/html` block.
 *
 * The block grammar keeps everything between the comment delimiters, so
 * markup parsed from serialized blocks, such as blocks pasted from the
 * WordPress block editor, starts and ends with the line breaks that set it
 * off from the delimiters.
 *
 * @param content HTML.
 * @return HTML without leading or trailing line breaks.
 */
export function trimLineBreaks( content: string ): string {
	return content.replace( /^(?:\r?\n)+|(?:\r?\n)+$/g, '' );
}
