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

	it( 'fails when the text to select is not in the document', async () => {
		await expect(
			runCase(
				{ request: 'Hi', document: 'One\n', select: { text: 'Two' } },
				{ transport: createTransport( [] ).transport }
			)
		).rejects.toThrow( 'The document does not have the text to select' );
	} );
} );
