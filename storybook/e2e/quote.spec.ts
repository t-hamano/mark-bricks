/**
 * Internal dependencies
 */
import { test } from './editor';

test.describe( 'Quote', () => {
	test( 'moves an empty last paragraph out of the quote on Enter', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '> a' );
		await editor.placeCaret( 'blockquote p', 'a' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.type( 'b' );
		await editor.expectMarkdown( '> a\n\nb\n' );
	} );
} );
