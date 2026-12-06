/**
 * External dependencies
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';

/**
 * Internal dependencies
 */
import {
	AiPanel,
	getFallbackProvider,
	getModelItems,
	type AiSettings,
} from './ai-panel';
import { PROVIDERS, type AiProvider } from '../../ai/providers';

describe( 'getModelItems', () => {
	it( 'lists the default model first, then every model by its id', () => {
		expect(
			getModelItems(
				[ { id: 'claude-opus-5-5' }, { id: 'claude-sonnet-5-5' } ],
				'claude-sonnet-5-5'
			)
		).toEqual( [
			{ value: 'default', label: 'Default (claude-sonnet-5-5)' },
			{ value: 'claude-opus-5-5', label: 'claude-opus-5-5' },
			{ value: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5' },
		] );
	} );
} );

describe( 'getFallbackProvider', () => {
	it( 'keeps a chosen provider that is connected', () => {
		expect(
			getFallbackProvider( 'openai', [ 'anthropic', 'openai' ] )
		).toBeNull();
	} );

	it( 'switches to a connected provider', () => {
		expect( getFallbackProvider( 'anthropic', [ 'openai' ] ) ).toBe(
			'openai'
		);
	} );

	it( 'keeps the chosen provider when none is connected', () => {
		expect( getFallbackProvider( 'openai', [] ) ).toBeNull();
	} );
} );

describe( 'AiPanel', () => {
	let container: HTMLDivElement;
	let root: Root;
	let savedKeys: Record< AiProvider, string | null >;
	const commands: Array< { command: string; provider?: string } > = [];
	const onChange = vi.fn();
	const onModelChange = vi.fn();

	beforeEach( () => {
		savedKeys = { anthropic: null, openai: null, google: null };
		commands.length = 0;
		onChange.mockReset();
		onModelChange.mockReset();
		mockIPC( ( command, args ) => {
			const payload = args as { key?: string; provider: AiProvider };
			commands.push( { command, provider: payload?.provider } );
			switch ( command ) {
				case 'has_ai_api_key':
					return savedKeys[ payload.provider ] !== null;
				case 'check_ai_api_key':
					if ( payload.key === 'sk-ant-invalid' ) {
						throw {
							code: 'http',
							status: 401,
							body: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
						};
					}
					return null;
				case 'save_ai_api_key':
					savedKeys[ payload.provider ] = payload.key ?? '';
					return null;
				case 'delete_ai_api_key':
					savedKeys[ payload.provider ] = null;
					return null;
			}
		} );
		container = document.createElement( 'div' );
		document.body.append( container );
		root = createRoot( container );
	} );

	afterEach( () => {
		act( () => root.unmount() );
		container.remove();
		clearMocks();
	} );

	async function render( settings: Partial< AiSettings > = {} ) {
		await act( async () => {
			root.render(
				<AiPanel
					settings={ {
						provider: 'anthropic',
						models: {},
						instructions: '',
						...settings,
					} }
					onChange={ onChange }
					onModelChange={ onModelChange }
				/>
			);
		} );
	}

	function card( provider: AiProvider ) {
		return container.querySelectorAll(
			'.preferences-modal__provider-card'
		)[ Object.keys( PROVIDERS ).indexOf( provider ) ] as HTMLElement;
	}

	function input( provider: AiProvider = 'anthropic' ) {
		return card( provider ).querySelector(
			'input[type="password"]'
		) as HTMLInputElement;
	}

	function button( label: string, provider: AiProvider = 'anthropic' ) {
		return [ ...card( provider ).querySelectorAll( 'button' ) ].find(
			( element ) => element.textContent === label
		);
	}

	function providerSelect() {
		return [ ...container.querySelectorAll( '[role="combobox"]' ) ].find(
			( element ) =>
				! element.closest( '.preferences-modal__provider-card' )
		) as HTMLElement | undefined;
	}

	async function typeKey( key: string, provider: AiProvider = 'anthropic' ) {
		await act( async () => {
			const setValue = Object.getOwnPropertyDescriptor(
				HTMLInputElement.prototype,
				'value'
			)!.set!;
			setValue.call( input( provider ), key );
			input( provider ).dispatchEvent(
				new Event( 'input', { bubbles: true } )
			);
		} );
	}

	async function choose( combobox: HTMLElement, label: string ) {
		await act( async () => {
			combobox.click();
		} );
		const option = [
			...document.querySelectorAll( '[role="option"]' ),
		].find( ( element ) => element.textContent === label );
		await act( async () => {
			( option as HTMLElement ).click();
		} );
	}

	it( 'shows a card for each provider, with links to its API keys and usage', async () => {
		await render();
		expect( card( 'anthropic' ).textContent ).toContain( 'Anthropic' );
		expect( card( 'anthropic' ).textContent ).toContain( 'Not connected' );
		const links = ( provider: AiProvider ) =>
			Array.from( card( provider ).querySelectorAll( 'a' ), ( link ) =>
				link.getAttribute( 'href' )
			);
		expect( links( 'anthropic' ) ).toEqual( [
			'https://platform.claude.com/settings/keys',
			'https://platform.claude.com/usage',
		] );
		expect( links( 'openai' ) ).toEqual( [
			'https://platform.openai.com/api-keys',
			'https://platform.openai.com/usage',
		] );
		expect( card( 'openai' ).textContent ).toContain( 'OpenAI' );
		expect( input( 'openai' ).placeholder ).toBe( 'sk-…' );
		expect( links( 'google' ) ).toEqual( [
			'https://aistudio.google.com/api-keys',
			'https://aistudio.google.com/usage',
		] );
		expect( card( 'google' ).textContent ).toContain( 'Google Gemini' );
		expect( input( 'google' ).placeholder ).toBe( 'AIza…' );
	} );

	it( 'shows the API key note once, above the cards', async () => {
		await render();
		const note = 'only sent to the corresponding provider’s API.';
		expect( container.textContent?.split( note ).length ).toBe( 2 );
		for ( const provider of [ 'anthropic', 'openai', 'google' ] as const ) {
			expect( card( provider ).textContent ).not.toContain( note );
		}
	} );

	it( 'hides the provider without a connected provider', async () => {
		await render();
		expect( providerSelect() ).toBeUndefined();
	} );

	it( 'saves the API key, then shows the card as connected', async () => {
		await render();
		await typeKey( 'sk-ant-key' );
		await act( async () => {
			button( 'Save' )!.click();
		} );
		expect( savedKeys.anthropic ).toBe( 'sk-ant-key' );
		expect( input().value ).not.toContain( 'sk-ant' );
		expect( input().disabled ).toBe( true );
		expect( button( 'Delete' ) ).toBeDefined();
		expect( card( 'anthropic' ).textContent ).toContain( 'Connected' );
		expect( card( 'openai' ).textContent ).toContain( 'Not connected' );
	} );

	it( 'does not save an API key the API refuses', async () => {
		await render();
		await typeKey( 'sk-ant-invalid' );
		await act( async () => {
			button( 'Save' )!.click();
		} );
		expect( savedKeys.anthropic ).toBeNull();
		expect( input().value ).toBe( 'sk-ant-invalid' );
		expect( container.textContent ).toContain(
			'This API key is not valid.'
		);
	} );

	it( 'lists the models of the provider', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		await render();
		await act( async () => {
			(
				card( 'anthropic' ).querySelector(
					'[role="combobox"]'
				) as HTMLElement
			 ).click();
		} );
		const options = Array.from(
			document.querySelectorAll( '[role="option"]' ),
			( option ) => option.textContent
		);
		expect( options ).toEqual( [
			'Default (claude-sonnet-5-5)',
			...PROVIDERS.anthropic.models.map( ( model ) => model.id ),
		] );
	} );

	it( 'shows that a model no longer listed is not selected', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		await render( { models: { anthropic: 'claude-opus-4-8' } } );
		expect( card( 'anthropic' ).textContent ).toContain(
			'The model claude-opus-4-8 is no longer available, so no model is selected.'
		);
		expect( card( 'anthropic' ).textContent ).toContain(
			'No model selected'
		);
		expect( card( 'anthropic' ).textContent ).not.toContain( 'Connected' );
		expect(
			card( 'anthropic' ).querySelector( '[role="combobox"]' )
				?.textContent
		).not.toContain( 'claude' );
	} );

	it( 'shows no notice for a listed model', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		await render( { models: { anthropic: 'claude-opus-5-5' } } );
		expect( card( 'anthropic' ).textContent ).not.toContain(
			'no longer available'
		);
		expect( card( 'anthropic' ).textContent ).not.toContain(
			'No model selected'
		);
	} );

	it( 'deletes the API key and forgets its model', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		await render( {
			models: { anthropic: 'claude-sonnet-5-5', openai: 'gpt-6-mini' },
		} );
		await act( async () => {
			button( 'Delete' )!.click();
		} );
		expect( savedKeys.anthropic ).toBeNull();
		expect( container.textContent ).toContain( 'The API key was deleted.' );
		expect( input().disabled ).toBe( false );
		expect( input().value ).toBe( '' );
		expect( onModelChange ).toHaveBeenCalledWith( 'anthropic', '' );
		expect( card( 'anthropic' ).textContent ).not.toContain( 'Model' );
		expect( providerSelect() ).toBeUndefined();
	} );

	it( 'changes the model of its provider', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		await render( { models: { openai: 'gpt-6-mini' } } );
		await choose(
			card( 'anthropic' ).querySelector(
				'[role="combobox"]'
			) as HTMLElement,
			'claude-opus-5-5'
		);
		expect( onModelChange ).toHaveBeenCalledWith(
			'anthropic',
			'claude-opus-5-5'
		);
	} );

	it( 'uses the only connected provider', async () => {
		savedKeys.openai = 'sk-key';
		await render();
		expect( onChange ).toHaveBeenCalledWith( { provider: 'openai' } );
		expect( providerSelect()?.hasAttribute( 'data-disabled' ) ).toBe(
			true
		);
	} );

	it( 'chooses among the connected providers', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		savedKeys.openai = 'sk-key';
		await render();
		expect( onChange ).not.toHaveBeenCalled();
		expect( providerSelect()?.hasAttribute( 'data-disabled' ) ).toBe(
			false
		);
		await choose( providerSelect()!, 'OpenAI' );
		expect( onChange ).toHaveBeenCalledWith( { provider: 'openai' } );
	} );

	it( 'falls back to another connected provider when the key of the chosen one is deleted', async () => {
		savedKeys.anthropic = 'sk-ant-key';
		savedKeys.openai = 'sk-key';
		await render( { provider: 'openai' } );
		expect( onChange ).not.toHaveBeenCalled();
		await act( async () => {
			button( 'Delete', 'openai' )!.click();
		} );
		expect( onChange ).toHaveBeenCalledWith( { provider: 'anthropic' } );
	} );

	it( 'saves the custom instructions', async () => {
		await render( { instructions: 'Be brief.' } );
		const textarea = container.querySelector( 'textarea' )!;
		expect( textarea.value ).toBe( 'Be brief.' );
		await act( async () => {
			const setValue = Object.getOwnPropertyDescriptor(
				HTMLTextAreaElement.prototype,
				'value'
			)!.set!;
			setValue.call( textarea, 'Write in English.' );
			textarea.dispatchEvent( new Event( 'input', { bubbles: true } ) );
		} );
		expect( onChange ).toHaveBeenCalledWith( {
			instructions: 'Write in English.',
		} );
	} );
} );
