/**
 * Splits a document into lines, without the empty line after the last line
 * break.
 *
 * @param document The document.
 * @return The lines.
 */
export function toLines( document: string ): string[] {
	return document === '' ? [] : document.replace( /\n$/, '' ).split( '\n' );
}

/**
 * Prefixes each line with its line number and a tab.
 *
 * @param lines     The lines.
 * @param firstLine The number of the first line.
 * @return The numbered lines.
 */
export function numberLines( lines: string[], firstLine: number ): string {
	return lines
		.map( ( line, index ) => `${ firstLine + index }\t${ line }` )
		.join( '\n' );
}

/**
 * Finds the lines of the selection, or the line new content goes after
 * when nothing is selected.
 *
 * @param document       The document.
 * @param selectionStart Where the selection starts, as a character offset.
 * @param selectionEnd   Where it ends.
 * @return The first and last line of the selection, or `afterLine`, 0 for
 *         the start of the document, when nothing is selected.
 */
export function getSelectionLines(
	document: string,
	selectionStart: number,
	selectionEnd: number
): { start: number; end: number } | { afterLine: number } {
	const lineAt = ( offset: number ) =>
		document.slice( 0, offset ).split( '\n' ).length;
	if ( selectionStart === selectionEnd ) {
		return { afterLine: lineAt( selectionStart ) - 1 };
	}
	// A selection that ends with a line break ends on the line before it.
	return {
		start: lineAt( selectionStart ),
		end: lineAt(
			document[ selectionEnd - 1 ] === '\n'
				? selectionEnd - 1
				: selectionEnd
		),
	};
}
