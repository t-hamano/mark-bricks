/**
 * Internal dependencies
 */
import { expect, test } from './editor';

// The editor's own key handling runs several store actions at once. Each key
// press must still be undone in one step.
test.describe( 'Undo', () => {
	test( 'undoes leaving a list in one step', async ( { editor, page } ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'b' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await expect( editor.canvas.locator( 'li' ) ).toHaveCount( 2 );

		await page.keyboard.press( 'ControlOrMeta+z' );
		await expect( editor.canvas.locator( 'li' ) ).toHaveCount( 3 );
		await editor.expectMarkdown( '- a\n- b\n-\n' );
	} );

	test( 'undoes and redoes indenting and outdenting an item', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'b', 'start' );
		await page.keyboard.press( 'Tab' );
		await editor.expectMarkdown( '- a\n  - b\n' );
		await page.keyboard.press( 'Shift+Tab' );
		await editor.expectMarkdown( '- a\n- b\n' );

		await page.keyboard.press( 'ControlOrMeta+z' );
		await editor.expectMarkdown( '- a\n  - b\n' );
		await page.keyboard.press( 'ControlOrMeta+z' );
		await editor.expectMarkdown( '- a\n- b\n' );
		await page.keyboard.press( 'ControlOrMeta+Shift+z' );
		await editor.expectMarkdown( '- a\n  - b\n' );
	} );

	test( 'undoes moving a paragraph out of a quote in one step', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '> a' );
		await editor.placeCaret( 'blockquote p', 'a' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await expect( editor.canvas.locator( 'blockquote p' ) ).toHaveCount(
			1
		);

		await page.keyboard.press( 'ControlOrMeta+z' );
		await expect( editor.canvas.locator( 'blockquote p' ) ).toHaveCount(
			2
		);
	} );
} );
