/**
 * Internal dependencies
 */
import { expect, test } from './editor';

test.describe( 'Link', () => {
	test( 'closes the link popover on Escape and keeps the caret in the text', async ( {
		editor,
		page,
	} ) => {
		await editor.open( 'see [link](https://example.com) here' );
		await editor.canvas.locator( 'a' ).click();
		const linkControl = page.locator( '.block-editor-link-control' );
		await expect( linkControl ).toBeVisible();

		await page.keyboard.press( 'Escape' );
		await expect( linkControl ).toBeHidden();
		// Typing still reaches the paragraph, so the focus stayed there.
		await page.keyboard.press( 'End' );
		await page.keyboard.type( '!' );
		await editor.expectMarkdown(
			'see [link](https://example.com) here!\n'
		);
	} );
} );
