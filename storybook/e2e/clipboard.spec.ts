/**
 * Internal dependencies
 */
import { expect, test } from './editor';

// Copying a custom HTML block together with a paragraph is left out until
// the flaky test in #408 is understood.
test.describe( 'Clipboard', () => {
	test( 'cuts blocks and pastes them back', async ( { editor, page } ) => {
		await editor.open( 'a\n\nb' );
		await editor.placeCaret( 'p', 'b' );
		await editor.selectToStart( 2 );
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
