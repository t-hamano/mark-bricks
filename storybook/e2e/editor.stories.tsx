/**
 * External dependencies
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { BlockEditor } from '@mark-bricks/editor';

/**
 * The editor for the end-to-end tests. Only built with `STORYBOOK_TESTS`, so
 * it stays out of the published Storybook.
 *
 * The tests pass the initial Markdown in the `markdown` query parameter of
 * the story's URL, and read the Markdown the editor emits from the
 * `markdown-output` element.
 */
function TestEditor() {
	const [ content, setContent ] = useState(
		() =>
			new URLSearchParams( window.location.search ).get( 'markdown' ) ??
			''
	);
	return (
		<div style={ { height: '100vh' } }>
			<BlockEditor content={ content } onChange={ setContent } />
			<pre data-testid="markdown-output" hidden>
				{ content }
			</pre>
		</div>
	);
}

const meta: Meta = {
	title: 'E2E',
	render: () => <TestEditor />,
};

export default meta;

export const Editor: StoryObj = {};
