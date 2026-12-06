/**
 * External dependencies
 */
import { describe, expect, it } from 'vitest';

/**
 * Internal dependencies
 */
import {
	formatNearby,
	formatOutline,
	isLongDocument,
	LONG_DOCUMENT,
	OUTLINE_LENGTH,
	parseHeadings,
	READ_LENGTH,
	readDocument,
} from './document-outline';

describe( 'parseHeadings', () => {
	it( 'lists the headings outside the front matter and code blocks', () => {
		const document = [
			'---',
			'# not a heading',
			'---',
			'# Title',
			'',
			'```md',
			'## Not a heading',
			'```',
			'## Section',
			'####### Too deep',
			'#hashtag',
		].join( '\n' );
		expect( parseHeadings( document ) ).toEqual( [
			{ line: 4, level: 1, text: '# Title' },
			{ line: 9, level: 2, text: '## Section' },
		] );
	} );

	it( 'closes a fence only with the same characters', () => {
		const document = [
			'~~~~',
			'```',
			'# Inside',
			'~~~~',
			'# Outside',
		].join( '\n' );
		expect( parseHeadings( document ) ).toEqual( [
			{ line: 5, level: 1, text: '# Outside' },
		] );
	} );
} );

describe( 'isLongDocument', () => {
	it( 'tells whether the document is longer than the limit', () => {
		expect( isLongDocument( 'a'.repeat( LONG_DOCUMENT ) ) ).toBe( false );
		expect( isLongDocument( 'a'.repeat( LONG_DOCUMENT + 1 ) ) ).toBe(
			true
		);
	} );
} );

describe( 'formatOutline', () => {
	it( 'lists the headings with their line numbers', () => {
		expect( formatOutline( '# Title\n\ntext\n## Section\n' ) ).toBe(
			[
				'<outline>',
				'The document has 4 lines, too many to send whole.',
				'These are its headings, each with its line number:',
				'1\t# Title',
				'4\t## Section',
				'</outline>',
			].join( '\n' )
		);
	} );

	it( 'says when the document has no headings', () => {
		expect( formatOutline( 'text\n' ) ).toContain( 'It has no headings.' );
	} );

	it( 'lists fewer levels of headings when they are many', () => {
		const sections = Array.from(
			{ length: 1500 },
			( _, index ) => `# Part ${ index }\n### ${ 'Detail '.repeat( 5 ) }`
		);
		const outline = formatOutline( sections.join( '\n' ) );
		expect( outline ).toContain( 'These are its headings up to level 2' );
		expect( outline ).not.toContain( '### ' );
		expect( outline.length ).toBeLessThan( OUTLINE_LENGTH + 200 );
	} );
} );

describe( 'formatNearby', () => {
	const document = Array.from(
		{ length: 100 },
		( _, index ) => `line ${ index + 1 }`
	).join( '\n' );
	const offsetOf = ( line: number ) => document.indexOf( `line ${ line }\n` );

	it( 'shows the lines around the selection', () => {
		const nearby = formatNearby( {
			document,
			selection: 'line 50\n',
			selectionStart: offsetOf( 50 ),
			selectionEnd: offsetOf( 51 ),
		} );
		expect( nearby ).toContain( '30\tline 30\n' );
		expect( nearby ).toContain(
			'49\tline 49\n[the selected lines 50-50]\n51\tline 51'
		);
		expect( nearby ).toContain( '70\tline 70\n</nearby>' );
		expect( nearby ).not.toContain( '29\t' );
		expect( nearby ).not.toContain( '71\t' );
	} );

	it( 'shows the lines around where new content goes', () => {
		const nearby = formatNearby( {
			document,
			selection: '',
			selectionStart: offsetOf( 3 ),
			selectionEnd: offsetOf( 3 ),
		} );
		expect( nearby ).toContain(
			'<nearby>\nThe lines around the selection:\n1\tline 1\n2\tline 2\n3\tline 3'
		);
		expect( nearby ).toContain( '22\tline 22\n</nearby>' );
	} );

	it( 'shows fewer lines when they are long', () => {
		const long = Array.from(
			{ length: 100 },
			( _, index ) => `${ index + 1 } ${ 'x'.repeat( 300 ) }`
		).join( '\n' );
		const start = long.indexOf( '\n50 ' ) + 1;
		const nearby = formatNearby( {
			document: long,
			selection: '',
			selectionStart: start,
			selectionEnd: start,
		} );
		expect( nearby.length ).toBeLessThanOrEqual( 8100 );
		expect( nearby ).toContain( '49\t49 ' );
		expect( nearby ).not.toContain( '30\t30 ' );
	} );
} );

describe( 'readDocument', () => {
	const document = 'one\ntwo\nThree\nfour\n';

	it( 'reads the lines, numbered', () => {
		expect(
			readDocument( document, { tool: 'read_lines', start: 2, end: 3 } )
		).toEqual( { status: 'done', content: '2\ttwo\n3\tThree' } );
	} );

	it( 'reads up to the last line', () => {
		expect(
			readDocument( document, { tool: 'read_lines', start: 4, end: 99 } )
		).toEqual( { status: 'done', content: '4\tfour' } );
	} );

	it( 'fails for lines the document does not have', () => {
		expect(
			readDocument( document, { tool: 'read_lines', start: 9, end: 12 } )
		).toEqual( {
			status: 'failed',
			reason: 'There are no lines from 9 to 12. The document has 4 lines.',
		} );
	} );

	it( 'leaves out the lines that are too long to read at once', () => {
		const line = 'x'.repeat( READ_LENGTH / 4 );
		const long = Array( 10 ).fill( line ).join( '\n' );
		const result = readDocument( long, {
			tool: 'read_lines',
			start: 1,
			end: 10,
		} );
		expect( result.status ).toBe( 'done' );
		const content = result.status === 'done' ? result.content : '';
		expect( content ).toContain( '3\t' );
		expect( content ).not.toContain( '4\t' );
		expect( content ).toContain( '[Lines 4-10 were left out' );
	} );

	it( 'finds the lines with the text, ignoring case', () => {
		expect(
			readDocument( document, { tool: 'find_text', query: 'three' } )
		).toEqual( { status: 'done', content: '3\tThree' } );
		expect(
			readDocument( document, { tool: 'find_text', query: 'five' } )
		).toEqual( {
			status: 'done',
			content: 'No line has the text "five".',
		} );
	} );

	it( 'lists at most 30 lines found', () => {
		const many = Array( 40 ).fill( 'match' ).join( '\n' );
		const result = readDocument( many, {
			tool: 'find_text',
			query: 'match',
		} );
		const content = result.status === 'done' ? result.content : '';
		expect( content.split( '\n' ) ).toHaveLength( 31 );
		expect( content ).toContain( '…and 10 more lines.' );
	} );
} );
