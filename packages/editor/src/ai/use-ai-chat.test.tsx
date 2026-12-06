// @vitest-environment jsdom

/**
 * External dependencies
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Internal dependencies
 */
import type { AiChatRequest, AiPlatform } from './types';
import { useAiChat, type AiChat } from './use-ai-chat';

(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
 ).IS_REACT_ACT_ENVIRONMENT = true;

describe( 'useAiChat', () => {
	let container: HTMLDivElement;
	let root: Root;
	let chat: AiChat;
	let request: AiChatRequest;
	let renders: number;
	const frames: FrameRequestCallback[] = [];

	const ai: AiPlatform = {
		hasApiKey: () => Promise.resolve( true ),
		chat: ( next ) => {
			request = next;
			return new Promise( () => {} );
		},
	};

	function Probe() {
		renders++;
		chat = useAiChat( {
			ai,
			editorMode: 'visual',
			createTarget: () => null,
		} );
		return null;
	}

	function answer() {
		const { messages } = chat.conversation;
		const last = messages[ messages.length - 1 ];
		return last?.role === 'assistant' ? last : undefined;
	}

	function runFrames() {
		act( () => {
			frames.splice( 0 ).forEach( ( frame ) => frame( 0 ) );
		} );
	}

	beforeEach( () => {
		frames.length = 0;
		renders = 0;
		vi.stubGlobal(
			'requestAnimationFrame',
			( frame: FrameRequestCallback ) => frames.push( frame )
		);
		vi.stubGlobal( 'cancelAnimationFrame', ( id: number ) => {
			delete frames[ id - 1 ];
		} );
		container = document.createElement( 'div' );
		root = createRoot( container );
		act( () => root.render( <Probe /> ) );
		act( () => chat.send( 'Question' ) );
	} );

	afterEach( () => {
		act( () => root.unmount() );
		vi.unstubAllGlobals();
	} );

	it( 'adds the text streamed in one frame at once', () => {
		const before = renders;
		act( () => {
			request.onEvent( { type: 'text', text: 'One ' } );
			request.onEvent( { type: 'text', text: 'two ' } );
			request.onEvent( { type: 'text', text: 'three' } );
		} );
		expect( answer()?.text ).toBe( '' );
		expect( renders ).toBe( before );
		runFrames();
		expect( answer()?.text ).toBe( 'One two three' );
		expect( renders ).toBe( before + 1 );
	} );

	it( 'adds the pending text before the next change', () => {
		act( () => {
			request.onEvent( { type: 'text', text: 'Thinking it over' } );
			request.onEvent( { type: 'activity', activity: 'thinking' } );
		} );
		expect( answer()?.text ).toBe( 'Thinking it over' );
		expect( answer()?.activity ).toBe( 'thinking' );
	} );

	it( 'takes back text that is still pending', () => {
		act( () => {
			request.onEvent( { type: 'text', text: 'Rewrote it.' } );
			request.onEvent( { type: 'discard_text', text: 'Rewrote it.' } );
		} );
		runFrames();
		expect( answer()?.text ).toBe( '' );
	} );

	it( 'keeps the pending text when the answer is stopped', () => {
		act( () => request.onEvent( { type: 'text', text: 'Partial' } ) );
		act( () => chat.stop() );
		expect( answer()?.text ).toBe( 'Partial' );
		expect( answer()?.status ).toBe( 'stopped' );
	} );

	it( 'drops the pending text when a new conversation starts', () => {
		act( () => request.onEvent( { type: 'text', text: 'Gone' } ) );
		act( () => chat.reset() );
		runFrames();
		expect( chat.conversation.messages ).toEqual( [] );
	} );
} );
