/**
 * External dependencies
 */
import { describe, expect, it } from 'vitest';

/**
 * Internal dependencies
 */
import { runCase } from '../runner';
import type { AiTransport } from '../../../apps/tauri/src/ai/transport-type';
import edit from '../../../apps/tauri/src/ai/anthropic/fixtures/edit.sse?raw';
import answer from '../../../apps/tauri/src/ai/anthropic/fixtures/answer.sse?raw';
import invalidEdit from '../../../apps/tauri/src/ai/anthropic/fixtures/invalid-edit.sse?raw';

/**
 * Answers each request with the next stream, and records the requests.
 *
 * @param streams The response body for each request.
 */
function createTransport( streams: string[] ) {
	const bodies: { messages: unknown[] }[] = [];
	const transport: AiTransport = async ( body, onChunk ) => {
		bodies.push( structuredClone( body ) as { messages: unknown[] } );
		const stream = streams.shift();
		if ( stream === undefined ) {
			throw new Error( 'No more streams' );
		}
		onChunk( stream );
	};
	return { transport, bodies };
}

/**
 * Builds a streamed answer that writes the text, then calls the edit tool
 * with each input.
 *
 * @param text   The answer's text.
 * @param inputs The edit tool's inputs.
 */
function toStream( text: string, inputs: object[] ) {
	const events: object[] = [
		{
			type: 'message_start',
			message: {
				id: 'msg_01',
				type: 'message',
				role: 'assistant',
				content: [],
				stop_reason: null,
				usage: { input_tokens: 100, output_tokens: 1 },
			},
		},
		{
			type: 'content_block_start',
			index: 0,
			content_block: { type: 'text', text: '' },
		},
		{
			type: 'content_block_delta',
			index: 0,
			delta: { type: 'text_delta', text },
		},
		{ type: 'content_block_stop', index: 0 },
		...inputs.flatMap( ( input, offset ) => [
			{
				type: 'content_block_start',
				index: offset + 1,
				content_block: {
					type: 'tool_use',
					id: `toolu_${ offset }`,
					name: 'edit_document',
					input: {},
				},
			},
			{
				type: 'content_block_delta',
				index: offset + 1,
				delta: {
					type: 'input_json_delta',
					partial_json: JSON.stringify( input ),
				},
			},
			{ type: 'content_block_stop', index: offset + 1 },
		] ),
		{
			type: 'message_delta',
			delta: { stop_reason: 'tool_use', stop_sequence: null },
			usage: { output_tokens: 50 },
		},
		{ type: 'message_stop' },
	];
	return events
		.map(
			( event ) =>
				`event: ${ ( event as { type: string } ).type }\ndata: ${ JSON.stringify( event ) }\n\n`
		)
		.join( '' );
}

describe( 'runCase', () => {
	it( 'applies the edits to the document, and reports the turn', async () => {
		const { transport } = createTransport( [ edit ] );
		const result = await runCase(
			{
				request: 'Make it shorter',
				document: '# Title\n\nA long\nparagraph.\n',
				select: { text: 'A long\nparagraph.' },
			},
			{ transport }
		);
		expect( result.document ).toBe( '# Title\n\nA short\nparagraph.\n' );
		expect( result.turns ).toHaveLength( 1 );
		expect( result.turns[ 0 ] ).toMatchObject( {
			applied: 1,
			failures: [],
			requests: [ [ 'text', 'editing', 'applied' ] ],
		} );
		expect( result.turns[ 0 ].text ).not.toBe( '' );
		expect( result.usage.requests ).toBe( 1 );
	} );

	it( 'sends the follow-up with the earlier turn', async () => {
		const { transport, bodies } = createTransport( [ answer, answer ] );
		const result = await runCase(
			{
				request: 'What is this?',
				followUp: 'And this?',
				document: '# Title\n',
			},
			{ transport }
		);
		expect( result.turns.map( ( turn ) => turn.request ) ).toEqual( [
			'What is this?',
			'And this?',
		] );
		expect( bodies[ 1 ].messages ).toHaveLength( 3 );
		expect( result.document ).toBe( '# Title\n' );
	} );

	it( 'counts a tool call that does not match its tool as a retry', async () => {
		const { transport } = createTransport( [ invalidEdit, edit ] );
		const result = await runCase(
			{
				request: 'Make it shorter',
				document: '# Title\n\nA long\nparagraph.\n',
				select: { text: 'A long\nparagraph.' },
			},
			{ transport }
		);
		expect( result.turns[ 0 ].failures ).toHaveLength( 1 );
		expect( result.turns[ 0 ].requests[ 0 ] ).toContain( 'invalid' );
		expect( result.usage.retries ).toBe( 1 );
		expect( result.usage.requests ).toBe( 2 );
	} );

	it( 'moves the selection with the edits before it', async () => {
		const { transport } = createTransport( [
			toStream( 'Rewriting both.', [
				{
					action: 'replace_text',
					find: 'Intro',
					markdown: 'A much longer introduction',
				},
				{ action: 'replace', markdown: 'New target' },
			] ),
		] );
		const result = await runCase(
			{
				request: 'Rewrite them',
				document: 'Intro\n\nTarget\n\nEnd\n',
				select: { text: 'Target' },
			},
			{ transport }
		);
		expect( result.document ).toBe(
			'A much longer introduction\n\nNew target\n\nEnd\n'
		);
		expect( result.turns[ 0 ].applied ).toBe( 2 );
	} );

	it( 'fails when the text to select is not in the document', async () => {
		await expect(
			runCase(
				{ request: 'Hi', document: 'One\n', select: { text: 'Two' } },
				{ transport: createTransport( [] ).transport }
			)
		).rejects.toThrow( 'The document does not have the text to select' );
	} );
} );
