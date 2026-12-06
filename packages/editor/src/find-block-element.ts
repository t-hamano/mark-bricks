/**
 * Finds the element of a block, in the page or in the canvas iframe.
 *
 * @param clientId Client ID of the block.
 * @return The element, or `null` when it is not rendered.
 */
export function findBlockElement( clientId: string ): HTMLElement | null {
	const documents = [
		document,
		...Array.from(
			document.querySelectorAll( 'iframe' ),
			( frame ) => frame.contentDocument
		),
	];
	for ( const doc of documents ) {
		const element = doc?.getElementById( `block-${ clientId }` );
		if ( element ) {
			return element;
		}
	}
	return null;
}
