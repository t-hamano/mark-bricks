/**
 * Internal dependencies
 */
import { test } from './editor';

// Typing a Markdown prefix at the start of a paragraph turns it into a block.
const PREFIXES = [
	{ name: 'an unordered list', typed: '- x', markdown: '- x' },
	{ name: 'an ordered list', typed: '1. x', markdown: '1. x' },
	{ name: 'a heading', typed: '# x', markdown: '# x' },
	{ name: 'a quote', typed: '> x', markdown: '> x' },
];

// Typing the whole line and pressing Enter turns it into a block.
const LINES = [
	{ name: 'a code block', typed: '```', markdown: '```\n```' },
	{ name: 'a separator', typed: '---', markdown: '---' },
];

test.describe( 'Input rules', () => {
	for ( const { name, typed, markdown } of PREFIXES ) {
		test( `creates ${ name } from \`${ typed }\``, async ( {
			editor,
			page,
		} ) => {
			await editor.open( 'a' );
			await editor.placeCaret( 'p', 'a' );
			await page.keyboard.press( 'Enter' );
			await page.keyboard.type( typed );
			await editor.expectMarkdown( `a\n\n${ markdown }\n` );
		} );
	}

	for ( const { name, typed, markdown } of LINES ) {
		test( `creates ${ name } from \`${ typed }\` and Enter`, async ( {
			editor,
			page,
		} ) => {
			await editor.open( 'a' );
			await editor.placeCaret( 'p', 'a' );
			await page.keyboard.press( 'Enter' );
			await page.keyboard.type( typed );
			await page.keyboard.press( 'Enter' );
			await editor.expectMarkdown( `a\n\n${ markdown }\n` );
		} );
	}
} );
