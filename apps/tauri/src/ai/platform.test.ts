/**
 * External dependencies
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, openPreferences } = vi.hoisted( () => ( {
	invoke: vi.fn(),
	openPreferences: vi.fn(),
} ) );

vi.mock( '@tauri-apps/api/core', () => ( {
	invoke,
	Channel: class {
		onmessage: ( message: unknown ) => void = () => {};
	},
} ) );

vi.mock( '../components/preferences-modal/open', () => ( {
	openPreferences,
} ) );

/**
 * WordPress dependencies
 */
import { dispatch, select } from '@wordpress/data';
import { store as preferencesStore } from '@wordpress/preferences';

/**
 * Internal dependencies
 */
import { aiPlatform } from './platform';
import { DEFAULT_MODEL } from './anthropic';
import { DEFAULT_MODEL as OPENAI_DEFAULT_MODEL } from './openai';

/**
 * Sends a message, and resolves with the model of the request.
 */
async function modelOfRequest() {
	return ( await requestOf() ).model;
}

/**
 * Sends a message, and resolves with the provider and the model of the
 * request.
 */
async function requestOf() {
	let model: unknown;
	let provider: unknown;
	invoke.mockImplementation(
		async ( command: string, args: { body: string; provider: string } ) => {
			if ( command === 'ai_request' ) {
				model = JSON.parse( args.body ).model;
				provider = args.provider;
				throw { code: 'cancelled' };
			}
		}
	);
	await expect(
		aiPlatform.chat( {
			system: '',
			messages: [ { role: 'user', text: 'Hello' } ],
			onEvent: () => {},
			signal: new AbortController().signal,
		} )
	).rejects.toThrow();
	return { model, provider };
}

beforeEach( () => {
	invoke.mockReset();
	dispatch( preferencesStore ).set( 'mark-bricks', 'aiModels', {} );
	dispatch( preferencesStore ).set( 'mark-bricks', 'aiProvider', undefined );
} );

describe( 'aiPlatform', () => {
	it( 'uses the default model when none is chosen', async () => {
		expect( await modelOfRequest() ).toBe( DEFAULT_MODEL );
	} );

	it( 'uses the model chosen in the preferences', async () => {
		dispatch( preferencesStore ).set( 'mark-bricks', 'aiModels', {
			anthropic: 'claude-opus-5-5',
		} );
		expect( await modelOfRequest() ).toBe( 'claude-opus-5-5' );
	} );

	it( 'forgets a chosen model that is no longer listed, and says so', async () => {
		dispatch( preferencesStore ).set( 'mark-bricks', 'aiModels', {
			anthropic: 'claude-opus-4-8',
			openai: 'gpt-6.1-terra',
		} );
		await expect(
			aiPlatform.chat( {
				system: '',
				messages: [ { role: 'user', text: 'Hello' } ],
				onEvent: () => {},
				signal: new AbortController().signal,
			} )
		).rejects.toThrow(
			'The model claude-opus-4-8 is no longer available, so no model is selected.'
		);
		expect( invoke ).not.toHaveBeenCalledWith(
			'ai_request',
			expect.anything()
		);
		expect(
			select( preferencesStore ).get( 'mark-bricks', 'aiModels' )
		).toEqual( { openai: 'gpt-6.1-terra' } );
		expect( await modelOfRequest() ).toBe( DEFAULT_MODEL );
	} );

	it( 'uses the model chosen for the chosen provider', async () => {
		dispatch( preferencesStore ).set( 'mark-bricks', 'aiModels', {
			anthropic: 'claude-opus-5-5',
			openai: 'gpt-6.1-terra',
		} );
		dispatch( preferencesStore ).set(
			'mark-bricks',
			'aiProvider',
			'openai'
		);
		expect( await requestOf() ).toEqual( {
			provider: 'openai',
			model: 'gpt-6.1-terra',
		} );
	} );

	it( 'uses OpenAI and its default model when it is chosen', async () => {
		dispatch( preferencesStore ).set(
			'mark-bricks',
			'aiProvider',
			'openai'
		);
		expect( await requestOf() ).toEqual( {
			provider: 'openai',
			model: OPENAI_DEFAULT_MODEL,
		} );
		invoke.mockResolvedValue( false );
		await aiPlatform.hasApiKey();
		expect( invoke ).toHaveBeenCalledWith( 'has_ai_api_key', {
			provider: 'openai',
		} );
	} );

	it( 'checks the API key', async () => {
		invoke.mockResolvedValue( true );
		await expect( aiPlatform.hasApiKey() ).resolves.toBe( true );
		expect( invoke ).toHaveBeenCalledWith( 'has_ai_api_key', {
			provider: 'anthropic',
		} );
	} );

	it( 'switches to a provider with a key when the chosen one has none', async () => {
		invoke.mockImplementation(
			async ( _command: string, args: { provider: string } ) =>
				args.provider === 'openai'
		);
		await expect( aiPlatform.hasApiKey() ).resolves.toBe( true );
		expect(
			select( preferencesStore ).get( 'mark-bricks', 'aiProvider' )
		).toBe( 'openai' );
	} );

	it( 'reports no key when no provider has one', async () => {
		invoke.mockResolvedValue( false );
		await expect( aiPlatform.hasApiKey() ).resolves.toBe( false );
	} );

	it( 'opens the preferences on the AI Assistant tab', () => {
		aiPlatform.openSettings!();
		expect( openPreferences ).toHaveBeenCalledWith( 'ai' );
	} );
} );
