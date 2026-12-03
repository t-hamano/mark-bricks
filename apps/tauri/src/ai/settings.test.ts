/**
 * External dependencies
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';

/**
 * Internal dependencies
 */
import {
	deleteApiKey,
	hasAnyApiKey,
	saveApiKey,
	subscribeApiKeys,
} from './settings';

afterEach( () => {
	clearMocks();
} );

describe( 'hasAnyApiKey', () => {
	it( 'is true when one provider has an API key', async () => {
		mockIPC( ( command, args ) => {
			if ( command === 'has_ai_api_key' ) {
				return ( args as { provider: string } ).provider === 'openai';
			}
		} );
		await expect( hasAnyApiKey() ).resolves.toBe( true );
	} );

	it( 'is false when no provider has an API key', async () => {
		mockIPC( ( command ) => {
			if ( command === 'has_ai_api_key' ) {
				return false;
			}
		} );
		await expect( hasAnyApiKey() ).resolves.toBe( false );
	} );
} );

describe( 'subscribeApiKeys', () => {
	it( 'calls the listener when a key is saved or deleted', async () => {
		mockIPC( () => undefined );
		const listener = vi.fn();
		const unsubscribe = subscribeApiKeys( listener );
		await saveApiKey( 'anthropic', 'key' );
		await deleteApiKey( 'anthropic' );
		expect( listener ).toHaveBeenCalledTimes( 2 );
		unsubscribe();
		await saveApiKey( 'anthropic', 'key' );
		expect( listener ).toHaveBeenCalledTimes( 2 );
	} );
} );
