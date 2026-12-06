/**
 * External dependencies
 */
import { describe, expect, it } from 'vitest';

/**
 * Internal dependencies
 */
import {
	buildRequestBody,
	NO_MORE_TOOLS,
	toMessageParams,
	type MessageParam,
} from './request';

describe( 'toMessageParams', () => {
	it( 'converts text messages', () => {
		expect(
			toMessageParams( [
				{ role: 'user', text: 'Hi' },
				{ role: 'assistant', text: 'Hello' },
				{ role: 'user', text: 'Shorter' },
			] )
		).toEqual( [
			{ role: 'user', content: [ { type: 'text', text: 'Hi' } ] },
			{ role: 'assistant', content: [ { type: 'text', text: 'Hello' } ] },
			{ role: 'user', content: [ { type: 'text', text: 'Shorter' } ] },
		] );
	} );

	it( 'turns an edit into the text and a tool use, with its result in the next user message', () => {
		const edit = { action: 'replace' as const, markdown: '# Title' };
		expect(
			toMessageParams( [
				{ role: 'user', text: 'Add a title' },
				{ role: 'assistant', text: 'Added a title.', edits: [ edit ] },
				{ role: 'user', text: 'Thanks' },
			] )
		).toEqual( [
			{
				role: 'user',
				content: [ { type: 'text', text: 'Add a title' } ],
			},
			{
				role: 'assistant',
				content: [
					{ type: 'text', text: 'Added a title.' },
					{
						type: 'tool_use',
						id: 'toolu_history_1_0',
						name: 'edit_document',
						input: { ...edit, find: '' },
					},
				],
			},
			{
				role: 'user',
				content: [
					{
						type: 'tool_result',
						tool_use_id: 'toolu_history_1_0',
						content: 'The edit was applied.',
					},
					{ type: 'text', text: 'Thanks' },
				],
			},
		] );
	} );

	it( 'puts the result of an edit without text in the next user message', () => {
		const edit = { action: 'insert_after' as const, markdown: 'More' };
		expect(
			toMessageParams( [
				{ role: 'user', text: 'Continue' },
				{ role: 'assistant', text: '', edits: [ edit ] },
				{ role: 'user', text: 'Again' },
			] ).slice( 1 )
		).toEqual( [
			{
				role: 'assistant',
				content: [
					{
						type: 'tool_use',
						id: 'toolu_history_1_0',
						name: 'edit_document',
						input: { ...edit, find: '' },
					},
				],
			},
			{
				role: 'user',
				content: [
					{
						type: 'tool_result',
						tool_use_id: 'toolu_history_1_0',
						content: 'The edit was applied.',
					},
					{ type: 'text', text: 'Again' },
				],
			},
		] );
	} );
} );

describe( 'buildRequestBody', () => {
	const base = { model: 'claude-opus-5-5', system: 'S', messages: [] };

	it( 'builds a streamed request with the edit tool', () => {
		const body = buildRequestBody( base );
		expect( body ).toMatchObject( {
			model: 'claude-opus-5-5',
			stream: true,
			system: [
				{
					type: 'text',
					text: 'S',
					cache_control: { type: 'ephemeral' },
				},
			],
			tool_choice: { type: 'auto' },
			fallbacks: 'default',
		} );
		expect( body.tools ).toEqual( [
			expect.objectContaining( {
				name: 'edit_document',
				strict: true,
				eager_input_streaming: true,
			} ),
			expect.objectContaining( { name: 'read_lines', strict: true } ),
			expect.objectContaining( { name: 'find_text', strict: true } ),
		] );
	} );

	it( 'sets the effort of a listed model', () => {
		expect( buildRequestBody( base ).output_config ).toEqual( {
			effort: 'low',
		} );
	} );

	it( 'leaves the effort to a model that is not listed', () => {
		expect(
			buildRequestBody( { ...base, model: 'claude-opus-4-8' } )
		).not.toHaveProperty( 'output_config' );
	} );

	it( 'ends a cache entry after the last message', () => {
		const messages: MessageParam[] = [
			{ role: 'user', content: [ { type: 'text', text: 'One' } ] },
			{ role: 'assistant', content: [ { type: 'text', text: 'Two' } ] },
			{ role: 'user', content: 'Three' },
		];
		expect( buildRequestBody( { ...base, messages } ).messages ).toEqual( [
			messages[ 0 ],
			messages[ 1 ],
			{
				role: 'user',
				content: [
					{
						type: 'text',
						text: 'Three',
						cache_control: { type: 'ephemeral' },
					},
				],
			},
		] );
		// The messages given are left as they are.
		expect( messages[ 2 ].content ).toBe( 'Three' );
	} );

	it( 'leaves out an empty system prompt', () => {
		expect( buildRequestBody( { ...base, system: '' } ).system ).toEqual(
			[]
		);
	} );

	it( 'tells the model it may not edit, without changing the tools', () => {
		const messages: MessageParam[] = [
			{
				role: 'user',
				content: [
					{
						type: 'tool_result',
						tool_use_id: 'toolu_1',
						content: 'The edit was applied.',
					},
				],
			},
		];
		const body = buildRequestBody( {
			...base,
			messages,
			allowTools: false,
		} );
		expect( body.tool_choice ).toEqual(
			buildRequestBody( base ).tool_choice
		);
		expect( body.tools ).toEqual( buildRequestBody( base ).tools );
		expect( body.messages[ 0 ].content ).toEqual( [
			messages[ 0 ].content[ 0 ],
			{
				type: 'text',
				text: NO_MORE_TOOLS,
				cache_control: { type: 'ephemeral' },
			},
		] );
	} );
} );
