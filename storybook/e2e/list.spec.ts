/**
 * Internal dependencies
 */
import { test } from './editor';

test.describe( 'List', () => {
	test( 'leaves the list on Enter in an empty last item', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'b' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.type( 'c' );
		await editor.expectMarkdown( '- a\n- b\n\nc\n' );
	} );

	// A list item without siblings is edited without the canvas becoming the
	// editing host, so the keys reach the item another way.
	test( 'leaves a list of one item on Enter in an empty item', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a' );
		await editor.placeCaret( 'li', 'a' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.type( 'b' );
		await editor.expectMarkdown( '- a\n\nb\n' );
	} );

	test( 'splits the list on Enter in an empty middle item', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'a' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.type( 'c' );
		await editor.expectMarkdown( '- a\n\nc\n\n- b\n' );
	} );

	test( 'outdents an empty nested item on Enter', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n  - b' );
		await editor.placeCaret( 'li', 'b' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.type( 'c' );
		await editor.expectMarkdown( '- a\n  - b\n- c\n' );
	} );

	test( 'indents an item on Tab at its start and outdents it on Shift+Tab', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'b', 'start' );
		await page.keyboard.press( 'Tab' );
		await editor.expectMarkdown( '- a\n  - b\n' );
		await page.keyboard.press( 'Shift+Tab' );
		await editor.expectMarkdown( '- a\n- b\n' );
	} );

	test( 'indents an item on Space at its start', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'b', 'start' );
		await page.keyboard.press( ' ' );
		await editor.expectMarkdown( '- a\n  - b\n' );
	} );

	test( 'merges an item into the previous one on Backspace at its start', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- a\n- b' );
		await editor.placeCaret( 'li', 'b', 'start' );
		await page.keyboard.press( 'Backspace' );
		await editor.expectMarkdown( '- ab\n' );
	} );

	test( 'continues a task list on Enter at the end of a task item', async ( {
		editor,
		page,
	} ) => {
		await editor.open( '- [ ] a' );
		await editor.placeCaret( 'li', 'a' );
		await page.keyboard.press( 'Enter' );
		await page.keyboard.type( 'b' );
		await editor.expectMarkdown( '- [ ] a\n- [ ] b\n' );
	} );
} );
