/**
 * External dependencies
 */
import { describe, expect, it, vi } from 'vitest';
import type { AiStreamEvent } from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import { createChat, MAX_REQUESTS } from '../chat';
import { toEchoContent } from './answer';
import { anthropic } from '.';
import { createHttpError } from './errors';
import { NO_MORE_TOOLS, type RequestBody } from './request';
import answer from './fixtures/answer.sse?raw';
import edit from './fixtures/edit.sse?raw';
import twoEdits from './fixtures/two-edits.sse?raw';
import readLines from './fixtures/read-lines.sse?raw';
import editWithoutText from './fixtures/edit-without-text.sse?raw';
import afterEdit from './fixtures/after-edit.sse?raw';
import invalidEdit from './fixtures/invalid-edit.sse?raw';
import refusal from './fixtures/refusal.sse?raw';
import overloaded from './fixtures/overloaded.sse?raw';

/**
 * A transport that answers each request with the next stream, in chunks
 * of uneven sizes, and records the requests.
 *
 * @param streams The response body for each request.
 */
function createTransport( streams: string[] ) {
	const bodies: RequestBody[] = [];
	const transport = vi.fn(
		async ( body: object, onChunk: ( chunk: string ) => void ) => {
			bodies.push( structuredClone( body ) as RequestBody );
			const stream = streams.shift();
			if ( stream === undefined ) {
				throw new Error( 'No more streams' );
			}
			for ( let i = 0, size = 1; i < stream.length; i += size ) {
				size = ( size % 7 ) + 3;
				onChunk( stream.slice( i, i + size ) );
			}
		}
	);
	return { transport, bodies };
}

async function run( streams: string[], signal = new AbortController().signal ) {
	const { transport, bodies } = createTransport( streams );
	const events: AiStreamEvent[] = [];
	const chat = createChat( { provider: anthropic, transport } );
	const result = chat( {
		system: 'System prompt',
		messages: [ { role: 'user', text: 'Make it shorter' } ],
		onEvent: ( event ) => {
			events.push( event );
		},
		signal,
	} );
	return { result, events, bodies, transport };
}

/**
 * The text the events show, with the text they took back left out.
 *
 * @param events The events.
 */
function joinText( events: AiStreamEvent[] ) {
	return events.reduce( ( text, event ) => {
		if ( event.type === 'text' ) {
			return text + event.text;
		}
		if ( event.type === 'discard_text' ) {
			return text.slice( 0, text.length - event.text.length );
		}
		return text;
	}, '' );
}

/**
 * The kinds of the events, in order, with each run of text as one `text`.
 *
 * @param events The events.
 */
function toSteps( events: AiStreamEvent[] ) {
	return events
		.map( ( event ) =>
			event.type === 'activity' ? event.activity : event.type
		)
		.filter( ( step, index, steps ) => step !== steps[ index - 1 ] );
}

describe( 'createChat with Anthropic', () => {
	it( 'streams the text of an answer', async () => {
		const { result, events, bodies } = await run( [ answer ] );
		await result;
		expect( joinText( events ) ).toBe( '見出しは2つあります。' );
		expect( events.some( ( event ) => event.type === 'edit' ) ).toBe(
			false
		);
		expect( bodies ).toHaveLength( 1 );
		expect( bodies[ 0 ] ).toMatchObject( {
			system: [
				{
					type: 'text',
					text: 'System prompt',
					cache_control: { type: 'ephemeral' },
				},
			],
			messages: [
				{
					role: 'user',
					content: [ { type: 'text', text: 'Make it shorter' } ],
				},
			],
		} );
	} );

	it( 'reports when the model thinks and when it edits', async () => {
		const plain = await run( [ answer ] );
		await plain.result;
		expect( toSteps( plain.events ) ).toEqual( [
			'thinking',
			'text',
			'usage',
		] );

		const edited = await run( [ edit, afterEdit ] );
		await edited.result;
		expect( toSteps( edited.events ) ).toEqual( [
			'thinking',
			'text',
			'editing',
			'usage',
			'edit',
			'discard_text',
			'text',
			'usage',
		] );
	} );

	it( 'reports the tokens of each request', async () => {
		const { result, events } = await run( [ edit, afterEdit ] );
		await result;
		expect( events.filter( ( event ) => event.type === 'usage' ) ).toEqual(
			[
				{
					type: 'usage',
					usage: {
						inputTokens: 150,
						cachedInputTokens: 0,
						outputTokens: 60,
					},
				},
				{
					type: 'usage',
					usage: {
						inputTokens: 220,
						cachedInputTokens: 0,
						outputTokens: 9,
					},
				},
			]
		);
	} );

	it( 'ends the answer when the edit is applied after the model said what it changed', async () => {
		const { transport, bodies } = createTransport( [ edit ] );
		const chat = createChat( { provider: anthropic, transport } );
		const events: AiStreamEvent[] = [];
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) => {
				events.push( event );
				return event.type === 'edit'
					? { status: 'applied' }
					: undefined;
			},
			signal: new AbortController().signal,
		} );

		expect( bodies ).toHaveLength( 1 );
		expect( events.filter( ( event ) => event.type === 'edit' ) ).toEqual( [
			{
				type: 'edit',
				edit: { action: 'replace', markdown: 'A short\nparagraph.' },
			},
		] );
		expect( joinText( events ) ).toBe( 'Shortening the paragraph.' );
	} );

	it( 'applies several edits in order, and ends when they are all applied', async () => {
		const { transport, bodies } = createTransport( [ twoEdits ] );
		const chat = createChat( { provider: anthropic, transport } );
		const edits: unknown[] = [];
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) => {
				if ( event.type !== 'edit' ) {
					return;
				}
				edits.push( event.edit );
				return { status: 'applied' };
			},
			signal: new AbortController().signal,
		} );

		expect( bodies ).toHaveLength( 1 );
		expect( edits ).toEqual( [
			{ action: 'replace', markdown: 'A short\nparagraph.' },
			{ action: 'replace_text', find: 'Old', markdown: 'New' },
		] );
	} );

	it( 'sends what the model read back, and lets it edit after', async () => {
		const { transport, bodies } = createTransport( [ readLines, edit ] );
		const chat = createChat( { provider: anthropic, transport } );
		const events: AiStreamEvent[] = [];
		const reads: unknown[] = [];
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			read: ( request ) => {
				reads.push( request );
				return { status: 'done', content: '1\t# Title' };
			},
			onEvent: ( event ) => {
				events.push( event );
				return event.type === 'edit'
					? { status: 'applied' }
					: undefined;
			},
			signal: new AbortController().signal,
		} );

		expect( reads ).toEqual( [ { tool: 'read_lines', start: 1, end: 3 } ] );
		expect( events ).toContainEqual( {
			type: 'activity',
			activity: 'reading',
		} );
		expect( events ).toContainEqual( {
			type: 'discard_text',
			text: 'Reading the introduction.',
		} );
		expect( bodies ).toHaveLength( 2 );
		expect( bodies[ 1 ].messages[ 2 ] ).toEqual( {
			role: 'user',
			content: [
				{
					type: 'tool_result',
					tool_use_id: 'toolu_read',
					content: '1\t# Title',
					cache_control: { type: 'ephemeral' },
				},
			],
		} );
		expect(
			events.filter( ( event ) => event.type === 'edit' )
		).toHaveLength( 1 );
	} );

	it( 'stops letting the model read after too many requests', async () => {
		const { transport, bodies } = createTransport( [
			...Array( MAX_REQUESTS ).fill( readLines ),
			answer,
		] );
		const chat = createChat( { provider: anthropic, transport } );
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			read: () => ( { status: 'done', content: '1\t# Title' } ),
			onEvent: () => undefined,
			signal: new AbortController().signal,
		} );

		expect( bodies ).toHaveLength( MAX_REQUESTS + 1 );
		expect(
			JSON.stringify(
				bodies[ MAX_REQUESTS ].messages[
					bodies[ MAX_REQUESTS ].messages.length - 1
				]
			)
		).toContain( NO_MORE_TOOLS );
	} );

	it( 'tells the model when the document cannot be read', async () => {
		const { transport, bodies } = createTransport( [ readLines, answer ] );
		const chat = createChat( { provider: anthropic, transport } );
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: () => undefined,
			signal: new AbortController().signal,
		} );

		expect( bodies[ 1 ].messages[ 2 ].content ).toEqual( [
			expect.objectContaining( {
				content: 'The document is not available.',
				is_error: true,
			} ),
		] );
	} );

	it( 'sends the result of each edit back when one of them failed', async () => {
		const { transport, bodies } = createTransport( [
			twoEdits,
			afterEdit,
		] );
		const chat = createChat( { provider: anthropic, transport } );
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) => {
				if ( event.type !== 'edit' ) {
					return;
				}
				return event.edit.action === 'replace_text'
					? { status: 'failed', reason: 'Not found.' }
					: { status: 'applied' };
			},
			signal: new AbortController().signal,
		} );

		expect( bodies ).toHaveLength( 2 );
		expect( bodies[ 1 ].messages[ 2 ] ).toEqual( {
			role: 'user',
			content: [
				{
					type: 'tool_result',
					tool_use_id: 'toolu_01',
					content: 'The edit was applied.',
				},
				{
					type: 'tool_result',
					tool_use_id: 'toolu_02',
					content: 'Not found.',
					is_error: true,
					cache_control: { type: 'ephemeral' },
				},
			],
		} );
	} );

	it( 'continues the answer after an applied edit when the model said nothing before it', async () => {
		const { transport, bodies } = createTransport( [
			editWithoutText,
			afterEdit,
		] );
		const chat = createChat( { provider: anthropic, transport } );
		const events: AiStreamEvent[] = [];
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) => {
				events.push( event );
				return event.type === 'edit'
					? { status: 'applied' }
					: undefined;
			},
			signal: new AbortController().signal,
		} );

		expect( bodies ).toHaveLength( 2 );
		expect(
			events.some( ( event ) => event.type === 'discard_text' )
		).toBe( false );
		expect( joinText( events ) ).toBe( 'I cut it to one sentence.' );
	} );

	it( 'takes back the text before an edit that was not applied, and continues the answer', async () => {
		const { result, events, bodies } = await run( [ edit, afterEdit ] );
		await result;

		expect( events.filter( ( event ) => event.type === 'edit' ) ).toEqual( [
			{
				type: 'edit',
				edit: { action: 'replace', markdown: 'A short\nparagraph.' },
			},
		] );
		expect(
			events.filter( ( event ) => event.type === 'discard_text' )
		).toEqual( [
			{ type: 'discard_text', text: 'Shortening the paragraph.' },
		] );
		expect( joinText( events ) ).toBe( 'I cut it to one sentence.' );

		expect( bodies ).toHaveLength( 2 );
		const [ first, second ] = bodies;
		expect( second.system ).toEqual( first.system );
		expect( second.tools ).toEqual( first.tools );
		// The tool choice stays the same, so the messages are read from
		// the cache.
		expect( second.tool_choice ).toEqual( first.tool_choice );
		expect( second.messages.slice( 1 ) ).toEqual( [
			{
				role: 'assistant',
				content: [
					{ type: 'thinking', thinking: '', signature: 'sig_edit' },
					{ type: 'text', text: 'Shortening the paragraph.' },
					{
						type: 'tool_use',
						id: 'toolu_01',
						name: 'edit_document',
						input: {
							action: 'replace',
							markdown: 'A short\nparagraph.',
						},
					},
				],
			},
			{
				role: 'user',
				content: [
					{
						type: 'tool_result',
						tool_use_id: 'toolu_01',
						content: 'The edit was applied.',
					},
					{
						type: 'text',
						text: NO_MORE_TOOLS,
						cache_control: { type: 'ephemeral' },
					},
				],
			},
		] );
	} );

	it( 'lets the model try again after a failed edit', async () => {
		const { transport, bodies } = createTransport( [ edit, edit ] );
		const chat = createChat( { provider: anthropic, transport } );
		let edits = 0;
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) => {
				if ( event.type !== 'edit' ) {
					return;
				}
				edits++;
				return edits === 1
					? { status: 'failed', reason: 'Not found.' }
					: { status: 'applied' };
			},
			signal: new AbortController().signal,
		} );

		// The second edit is applied, so the answer ends with it.
		expect( bodies ).toHaveLength( 2 );
		expect( bodies[ 1 ].tool_choice ).toEqual( { type: 'auto' } );
		expect( bodies[ 1 ].messages[ 2 ] ).toEqual( {
			role: 'user',
			content: [
				{
					type: 'tool_result',
					tool_use_id: 'toolu_01',
					content: 'Not found.',
					is_error: true,
					cache_control: { type: 'ephemeral' },
				},
			],
		} );
	} );

	it( 'stops letting the model edit after three failed edits', async () => {
		const { transport, bodies } = createTransport( [
			edit,
			edit,
			edit,
			afterEdit,
		] );
		const chat = createChat( { provider: anthropic, transport } );
		await chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) =>
				event.type === 'edit'
					? { status: 'failed', reason: 'Not found.' }
					: undefined,
			signal: new AbortController().signal,
		} );

		expect( bodies ).toHaveLength( 4 );
		expect( bodies[ 2 ].tool_choice ).toMatchObject( { type: 'auto' } );
		expect( bodies[ 3 ].tool_choice ).toEqual( bodies[ 2 ].tool_choice );
		expect(
			JSON.stringify(
				bodies[ 3 ].messages[ bodies[ 3 ].messages.length - 1 ]
			)
		).toContain( 'You cannot edit or read the document again' );
	} );

	it( 'sends an edit whose input is not valid JSON back to the model', async () => {
		const { result, events, bodies } = await run( [
			invalidEdit,
			edit,
			afterEdit,
		] );
		await result;

		expect( bodies ).toHaveLength( 3 );
		expect(
			events.filter( ( event ) => event.type === 'edit' )
		).toHaveLength( 1 );
		expect( bodies[ 1 ].messages[ 1 ].content ).toContainEqual( {
			type: 'tool_use',
			id: 'toolu_01',
			name: 'edit_document',
			input: {},
		} );
		expect( bodies[ 1 ].messages[ 2 ] ).toEqual( {
			role: 'user',
			content: [
				{
					type: 'tool_result',
					tool_use_id: 'toolu_01',
					content: JSON.stringify( {
						INVALID_JSON:
							'{"action": "replace", "markdown": "A short',
					} ),
					is_error: true,
					cache_control: { type: 'ephemeral' },
				},
			],
		} );
	} );

	it( 'does not continue when the answer is stopped after the edit', async () => {
		const controller = new AbortController();
		const { transport } = createTransport( [ edit, afterEdit ] );
		const chat = createChat( { provider: anthropic, transport } );
		const result = chat( {
			system: 'System prompt',
			messages: [ { role: 'user', text: 'Make it shorter' } ],
			onEvent: ( event ) => {
				if ( event.type === 'edit' ) {
					controller.abort();
				}
			},
			signal: controller.signal,
		} );
		await expect( result ).rejects.toMatchObject( { name: 'AbortError' } );
		expect( transport ).toHaveBeenCalledTimes( 1 );
	} );

	it( 'rejects a response that ends before the message is complete', async () => {
		const truncated = edit.slice(
			0,
			edit.indexOf(
				'event: content_block_start\ndata: {"type":"content_block_start","index":2'
			)
		);
		const { result, events } = await run( [ truncated ] );
		await expect( result ).rejects.toThrow(
			'The connection closed before the answer was complete.'
		);
		expect( events.some( ( event ) => event.type === 'edit' ) ).toBe(
			false
		);
	} );

	it( 'rejects when the model declines', async () => {
		const { result } = await run( [ refusal ] );
		await expect( result ).rejects.toThrow(
			'The model declined to answer this request.'
		);
	} );

	it( 'rejects on an error event in the stream', async () => {
		const { result, events } = await run( [ overloaded ] );
		await expect( result ).rejects.toMatchObject( {
			errorType: 'overloaded_error',
		} );
		expect( joinText( events ) ).toBe( 'Here' );
	} );

	it( 'passes on the error of a failed response', async () => {
		const transport = vi.fn( async () => {
			throw createHttpError(
				401,
				'{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'
			);
		} );
		const chat = createChat( { provider: anthropic, transport } );
		await expect(
			chat( {
				system: '',
				messages: [ { role: 'user', text: 'Hi' } ],
				onEvent: () => {},
				signal: new AbortController().signal,
			} )
		).rejects.toThrow(
			'The API key is not valid. Check it in the settings.'
		);
	} );
} );

describe( 'toEchoContent', () => {
	it( 'leaves out empty text blocks', () => {
		expect(
			toEchoContent( [
				{ type: 'text', text: '' },
				{ type: 'text', text: 'Hi' },
			] )
		).toEqual( [ { type: 'text', text: 'Hi' } ] );
	} );

	it( 'leaves out the blocks of a model that declined mid-answer', () => {
		expect(
			toEchoContent( [
				{ type: 'thinking', thinking: '', signature: 'a' },
				{ type: 'text', text: 'Partial' },
				{
					type: 'tool_use',
					id: 'toolu_a',
					name: 'edit_document',
					input: {},
				},
				{ type: 'fallback', from: {}, to: {} },
				{ type: 'thinking', thinking: '', signature: 'b' },
				{ type: 'text', text: 'Rest' },
			] )
		).toEqual( [
			{ type: 'text', text: 'Partial' },
			{ type: 'thinking', thinking: '', signature: 'b' },
			{ type: 'text', text: 'Rest' },
		] );
	} );
} );

describe( 'createHttpError', () => {
	it( 'describes an error by its type', () => {
		expect(
			createHttpError(
				429,
				'{"type":"error","error":{"type":"rate_limit_error","message":"Slow down"}}'
			).message
		).toBe( 'Too many requests. Wait a moment and try again.' );
	} );

	it( 'falls back to the status when the body is not JSON', () => {
		const error = createHttpError( 529, '<html></html>' );
		expect( error.errorType ).toBe( 'overloaded_error' );
	} );

	it( 'shows the message of other errors', () => {
		expect(
			createHttpError(
				400,
				'{"type":"error","error":{"type":"invalid_request_error","message":"messages: bad"}}'
			).message
		).toBe( 'The request failed: messages: bad' );
	} );
} );
