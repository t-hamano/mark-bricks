/**
 * Internal dependencies
 */
import { expect, test } from './editor';

test.describe( 'Clipboard', () => {
	test( 'copies and pastes blocks, including a custom HTML block', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '<div>html</div>\n\npara' );
		await editor.placeCaret( 'p', 'para' );
		// The first press selects the text, the second every block.
		await page.keyboard.press( 'ControlOrMeta+a' );
		await page.keyboard.press( 'ControlOrMeta+a' );
		await page.keyboard.press( 'ControlOrMeta+c' );
		await expect( page.locator( '.components-snackbar' ) ).toHaveText(
			'Copied 2 blocks to clipboard.'
		);

		await editor.placeCaret( 'p', 'para' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'ControlOrMeta+v' );
		await editor.expectMarkdown(
			'<div>html</div>\n\npara\n\n<div>html</div>\n\npara\n'
		);
	} );

	test( 'cuts blocks and pastes them back', async ( { editor, page } ) => {
		await editor.open( 'a\n\nb' );
		await editor.placeCaret( 'p', 'b' );
		await page.keyboard.press( 'Shift+ControlOrMeta+Home' );
		await page.keyboard.press( 'ControlOrMeta+x' );
		await expect( page.locator( '.components-snackbar' ) ).toHaveText(
			'Moved 2 blocks to clipboard.'
		);
		await editor.expectMarkdown( '' );

		await page.keyboard.press( 'ControlOrMeta+v' );
		await editor.expectMarkdown( 'a\n\nb\n' );
	} );

	test( 'pastes Markdown text as blocks', async ( { editor, page } ) => {
		await editor.open( 'a' );
		await editor.placeCaret( 'p', 'a' );
		await page.keyboard.press( 'Enter' );
		await page.evaluate( () =>
			navigator.clipboard.writeText( '# Title\n\n- x\n- y' )
		);
		await page.keyboard.press( 'ControlOrMeta+v' );
		await editor.expectMarkdown( 'a\n\n# Title\n\n- x\n- y\n' );
	} );
} );
