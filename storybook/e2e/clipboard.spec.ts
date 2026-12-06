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
		await editor.placeCaret( 'p', 'para', 'start' );
		await editor.selectToStart( 2 );
		// Once the keys are released, the browser puts the caret in the HTML
		// block's code editor, which should not copy its line instead of the
		// blocks (#408). Copy after that, as a person does.
		await editor.settle();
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

	test( 'cuts every block, starting with a code block, and pastes them back', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '```\ncode\n```\n\npara' );
		await editor.placeCaret( 'p', 'para' );
		// The first press selects the text, the second every block. As a
		// person does, release the modifier key only after that, and cut once
		// the code editor has taken the caret.
		await page.keyboard.down( 'ControlOrMeta' );
		await page.keyboard.press( 'a' );
		await page.keyboard.press( 'a' );
		await expect(
			editor.canvas.locator( '.is-multi-selected' )
		).toHaveCount( 2 );
		await page.keyboard.up( 'ControlOrMeta' );
		await editor.settle();
		await page.keyboard.press( 'ControlOrMeta+x' );
		await expect( page.locator( '.components-snackbar' ) ).toHaveText(
			'Moved 2 blocks to clipboard.'
		);
		await editor.expectMarkdown( '' );

		await page.keyboard.press( 'ControlOrMeta+v' );
		await editor.expectMarkdown( '```\ncode\n```\n\npara\n' );
	} );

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

	test( 'copies and pastes a separator', async ( { editor, page } ) => {
		await editor.open( 'a\n\n---\n\nb' );
		await editor.canvas.locator( '.wp-block-separator' ).click();
		await page.keyboard.press( 'ControlOrMeta+c' );
		await expect( page.locator( '.components-snackbar' ) ).toHaveText(
			'Copied "Separator" to clipboard.'
		);

		await editor.placeCaret( 'p', 'b' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'ControlOrMeta+v' );
		await expect(
			editor.canvas.locator( '.block-editor-warning' )
		).toHaveCount( 0 );
		await editor.expectMarkdown( 'a\n\n---\n\nb\n\n---\n' );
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
