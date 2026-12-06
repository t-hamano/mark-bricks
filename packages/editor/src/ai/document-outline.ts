/**
 * Internal dependencies
 */
import type { EditContext } from './edit-target';
import { getSelectionLines, numberLines, toLines } from './lines';
import type { AiRead, AiReadResult } from './types';

/**
 * Above this many characters, about 20k tokens, the model gets an outline
 * of the document instead of the whole of it, and reads the lines it needs
 * with its read tools.
 */
export const LONG_DOCUMENT = 60000;

/**
 * How many characters the outline's headings have at most, about 10k
 * tokens. A longer outline lists fewer levels of headings.
 */
export const OUTLINE_LENGTH = 30000;

/**
 * How many lines around the selection, on each side, are sent with a long
 * document, and how many characters at most.
 */
const NEARBY_LINES = 20;
const NEARBY_LENGTH = 8000;

/**
 * How many characters `read_lines` returns at most.
 */
export const READ_LENGTH = 30000;

/**
 * How many lines a search returns at most, and how much of each.
 */
const MAX_FOUND = 30;
const FOUND_LENGTH = 200;

/**
 * A heading of the document.
 */
export type OutlineHeading = {
	/**
	 * The heading's line number, from 1.
	 */
	line: number;
	level: number;
	/**
	 * The heading's line as it is in the document.
	 */
	text: string;
};

const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Lists the headings of the document, in order. Lines in the front matter
 * and in fenced code blocks are not headings.
 *
 * @param document The document.
 * @return The headings.
 */
export function parseHeadings( document: string ): OutlineHeading[] {
	const lines = toLines( document );
	const headings: OutlineHeading[] = [];
	let index = 0;
	if ( lines[ 0 ] === '---' ) {
		const end = lines.indexOf( '---', 1 );
		if ( end > 0 ) {
			index = end + 1;
		}
	}
	let fence: string | null = null;
	for ( ; index < lines.length; index++ ) {
		const text = lines[ index ];
		const fenceMatch = text.match( FENCE );
		if ( fence !== null ) {
			// A fence closes with at least as many of the same characters.
			if (
				fenceMatch &&
				fenceMatch[ 1 ][ 0 ] === fence[ 0 ] &&
				fenceMatch[ 1 ].length >= fence.length &&
				! text.slice( fenceMatch[ 0 ].length ).trim()
			) {
				fence = null;
			}
			continue;
		}
		if ( fenceMatch ) {
			fence = fenceMatch[ 1 ];
			continue;
		}
		const heading = text.match( ATX_HEADING );
		if ( heading ) {
			headings.push( {
				line: index + 1,
				level: heading[ 1 ].length,
				text,
			} );
		}
	}
	return headings;
}

/**
 * Tells whether the document is sent as an outline.
 *
 * @param document The document.
 */
export function isLongDocument( document: string ): boolean {
	return document.length > LONG_DOCUMENT;
}

/**
 * Lists the headings, each with its line number, with fewer levels of
 * headings until the list fits in the outline.
 *
 * @param headings The headings of the document.
 * @return The lines, and the deepest level they list.
 */
function describeHeadings( headings: OutlineHeading[] ) {
	let lines = '';
	let maxLevel = 6;
	for ( ; maxLevel >= 1; maxLevel-- ) {
		lines = headings
			.filter( ( heading ) => heading.level <= maxLevel )
			.map( ( heading ) => `${ heading.line }\t${ heading.text }` )
			.join( '\n' );
		if ( lines.length <= OUTLINE_LENGTH ) {
			break;
		}
	}
	if ( lines.length > OUTLINE_LENGTH ) {
		lines = lines.slice( 0, lines.lastIndexOf( '\n', OUTLINE_LENGTH ) );
	}
	return { lines, maxLevel: Math.max( maxLevel, 1 ) };
}

/**
 * Shows a long document as an outline: its headings, each with its line
 * number. A very long outline lists fewer levels of headings.
 *
 * @param document The document.
 * @return The `<outline>` block.
 */
export function formatOutline( document: string ): string {
	const lineCount = toLines( document ).length;
	const headings = parseHeadings( document );
	const parts = [
		'<outline>',
		`The document has ${ lineCount } lines, too many to send whole.`,
	];
	if ( ! headings.length ) {
		parts.push( 'It has no headings.' );
	} else {
		const { lines, maxLevel } = describeHeadings( headings );
		const listed = lines ? lines.split( '\n' ).length : 0;
		const total = headings.filter(
			( heading ) => heading.level <= maxLevel
		).length;
		parts.push(
			[
				'These are its headings',
				maxLevel < 6 ? ` up to level ${ maxLevel }` : '',
				listed < total ? `, the first ${ listed } of ${ total }` : '',
				', each with its line number:',
			].join( '' ),
			lines
		);
	}
	parts.push( '</outline>' );
	return parts.join( '\n' );
}

/**
 * Shows the lines around the selection, or around where new content goes,
 * since the model may not have read them. Fewer lines are shown when they
 * are long.
 *
 * @param context The selection and the document.
 * @return The `<nearby>` block, or an empty string when there are no
 *         lines around the selection.
 */
export function formatNearby( context: EditContext ): string {
	const { document, selectionStart, selectionEnd } = context;
	const lines = toLines( document );
	const selected = getSelectionLines(
		document,
		selectionStart,
		selectionEnd
	);
	// The lines before the selection end at `before`, and the lines after
	// it start at `after`.
	const before =
		'afterLine' in selected ? selected.afterLine : selected.start - 1;
	const after =
		'afterLine' in selected ? selected.afterLine + 1 : selected.end + 1;
	for (
		let count = NEARBY_LINES;
		count > 0;
		count = Math.floor( count / 2 )
	) {
		const from = Math.max( 1, before - count + 1 );
		const to = Math.min( lines.length, after + count - 1 );
		const parts: string[] = [];
		if ( from <= before ) {
			parts.push( numberLines( lines.slice( from - 1, before ), from ) );
		}
		if ( 'start' in selected ) {
			parts.push(
				`[the selected lines ${ selected.start }-${ selected.end }]`
			);
		}
		if ( after <= to ) {
			parts.push( numberLines( lines.slice( after - 1, to ), after ) );
		}
		if ( from > before && after > to ) {
			return '';
		}
		const text = parts.join( '\n' );
		if ( text.length <= NEARBY_LENGTH ) {
			return [
				'<nearby>',
				'The lines around the selection:',
				text,
				'</nearby>',
			].join( '\n' );
		}
	}
	return '';
}

/**
 * Returns the lines from `start` to `end`, numbered. When they are too
 * long to read at once, the first of them are returned, with a note that
 * says which were left out.
 *
 * @param document The document.
 * @param start    The first line.
 * @param end      The last line.
 * @return What was read.
 */
function readLines(
	document: string,
	start: number,
	end: number
): AiReadResult {
	const lines = toLines( document );
	if ( ! lines.length ) {
		return { status: 'done', content: 'The document is empty.' };
	}
	const from = Math.max( 1, start );
	const to = Math.min( lines.length, end );
	if ( from > to ) {
		return {
			status: 'failed',
			reason: `There are no lines from ${ start } to ${ end }. The document has ${ lines.length } lines.`,
		};
	}
	let length = 0;
	let last = from;
	// At least one line is read, however long it is.
	for ( ; last < to; last++ ) {
		length += lines[ last - 1 ].length + 1;
		if ( length + lines[ last ].length > READ_LENGTH ) {
			break;
		}
	}
	const content = numberLines( lines.slice( from - 1, last ), from );
	return {
		status: 'done',
		content:
			last < to
				? `${ content }\n[Lines ${ last + 1 }-${ to } were left out, since they are too long to read at once. Read them with another call.]`
				: content,
	};
}

/**
 * Lists the lines that have the query, ignoring case.
 *
 * @param document The document.
 * @param query    The text to search for.
 * @return What was found.
 */
function findText( document: string, query: string ): AiReadResult {
	const needle = query.toLowerCase();
	const found: string[] = [];
	let count = 0;
	toLines( document ).forEach( ( line, index ) => {
		if ( ! line.toLowerCase().includes( needle ) ) {
			return;
		}
		count++;
		if ( found.length < MAX_FOUND ) {
			const text =
				line.length > FOUND_LENGTH
					? `${ line.slice( 0, FOUND_LENGTH ) }…`
					: line;
			found.push( `${ index + 1 }\t${ text }` );
		}
	} );
	if ( ! count ) {
		return {
			status: 'done',
			content: `No line has the text "${ query }".`,
		};
	}
	if ( count > found.length ) {
		found.push(
			`…and ${
				count - found.length
			} more lines. Search for longer text to narrow them down.`
		);
	}
	return { status: 'done', content: found.join( '\n' ) };
}

/**
 * Answers the model's request to read the document.
 *
 * @param document The document as it is now.
 * @param read     The request.
 * @return What was found.
 */
export function readDocument( document: string, read: AiRead ): AiReadResult {
	return read.tool === 'read_lines'
		? readLines( document, read.start, read.end )
		: findText( document, read.query );
}
