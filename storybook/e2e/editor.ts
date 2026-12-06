/**
 * External dependencies
 */
import type { Locator, Page } from '@playwright/test';

/**
 * Internal dependencies
 */
import { expect, storyUrl, test as base } from '../test-utils';

/**
 * Drives the editor of the `E2E` story.
 */
export class Editor {
	readonly page: Page;

	constructor( page: Page ) {
		this.page = page;
	}

	/**
	 * The document inside the editor canvas iframe.
	 */
	get canvas() {
		return this.page.frameLocator( 'iframe[name="editor-canvas"]' );
	}

	/**
	 * Opens the editor with a document.
	 *
	 * @param markdown The initial Markdown.
	 */
	async open( markdown: string ) {
		await this.page.goto(
			`${ storyUrl( 'e2e--editor' ) }&markdown=${ encodeURIComponent(
				markdown
			) }`
		);
		await expect(
			this.canvas.locator( '.is-root-container' )
		).toBeVisible();
	}

	/**
	 * Returns the editable text field of the block that contains the text.
	 *
	 * @param selector The block's selector, such as `li` or `p`.
	 * @param text     Text of the block.
	 */
	text( selector: string, text: string ): Locator {
		return this.canvas
			.locator(
				`${ selector } [contenteditable], ${ selector }[contenteditable]`
			)
			.filter( { hasText: new RegExp( `^${ text }$` ) } );
	}

	/**
	 * Places the caret at the start or end of a block's text.
	 *
	 * @param selector The block's selector, such as `li` or `p`.
	 * @param text     Text of the block.
	 * @param edge     Where to place the caret.
	 */
	async placeCaret(
		selector: string,
		text: string,
		edge: 'start' | 'end' = 'end'
	) {
		const field = this.text( selector, text );
		await field.click();
		// Keys pressed before the editor has selected the block can act on
		// the previous selection.
		await expect(
			field.locator( 'xpath=ancestor-or-self::*[@data-block][1]' )
		).toHaveClass( /\bis-selected\b/ );
		await this.page.keyboard.press( edge === 'start' ? 'Home' : 'End' );
	}

	/**
	 * Extends the selection from the caret to the start of the document and
	 * waits until the editor has selected the blocks up to there. The key is
	 * pressed again when the editor has not picked up the caret yet. As a
	 * person does, the modifier keys are released only after that.
	 *
	 * @param count The number of blocks to select.
	 */
	async selectToStart( count: number ) {
		const { keyboard } = this.page;
		await keyboard.down( 'Shift' );
		await keyboard.down( 'ControlOrMeta' );
		try {
			await expect( async () => {
				await keyboard.press( 'Home' );
				await expect(
					this.canvas.locator( '.is-multi-selected' )
				).toHaveCount( count, { timeout: 1000 } );
			} ).toPass();
		} finally {
			await keyboard.up( 'ControlOrMeta' );
			await keyboard.up( 'Shift' );
		}
	}

	/**
	 * Waits until the editor canvas has handled the events that the keys
	 * pressed so far caused, such as selection changes, the way a person's
	 * next key comes well after them.
	 */
	async settle() {
		await this.canvas
			.locator( 'body' )
			.evaluate(
				() =>
					new Promise( ( resolve ) =>
						requestAnimationFrame( () =>
							requestAnimationFrame( resolve )
						)
					)
			);
	}

	/**
	 * Waits until the editor has emitted the Markdown. The editor emits its
	 * changes after a short debounce.
	 *
	 * @param expected The expected Markdown.
	 */
	async expectMarkdown( expected: string ) {
		await expect
			.poll( () =>
				this.page.getByTestId( 'markdown-output' ).textContent()
			)
			.toBe( expected );
	}
}

export const test = base.extend< { editor: Editor } >( {
	editor: async ( { page }, provide ) => {
		await provide( new Editor( page ) );
	},
} );

export { expect };
