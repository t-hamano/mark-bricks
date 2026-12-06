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
import type { Conversation } from '../../ai/conversation';
import type { AiPlatform } from '../../ai/types';
import type { AiChat as AiChatState } from '../../ai/use-ai-chat';
import { AiChat } from './chat';

(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
 ).IS_REACT_ACT_ENVIRONMENT = true;

const ai: AiPlatform = {
	hasApiKey: () => Promise.resolve( true ),
	chat: () => Promise.resolve(),
};

const NOTICE = 'This conversation has grown long';

/**
 * A conversation with one question and its answer, which used the tokens.
 *
 * @param inputTokens The input tokens of the answer.
 * @param status      The status of the answer.
 */
function conversationWith(
	inputTokens: number,
	status: 'streaming' | 'done' = 'done'
): Conversation {
	return {
		id: 'conversation',
		messages: [
			{ id: 'question', role: 'user', text: 'Question' },
			{
				id: 'answer',
				role: 'assistant',
				text: 'Answer',
				status,
				usage: { inputTokens, outputTokens: 100 },
			},
		],
	};
}

describe( 'AiChat', () => {
	let container: HTMLDivElement;
	let root: Root;
	const reset = vi.fn();

	beforeEach( () => {
		// jsdom has no ResizeObserver, which the message box uses.
		vi.stubGlobal(
			'ResizeObserver',
			class {
				observe() {}
				disconnect() {}
			}
		);
		reset.mockReset();
		container = document.createElement( 'div' );
		document.body.appendChild( container );
		root = createRoot( container );
	} );

	afterEach( () => {
		act( () => root.unmount() );
		container.remove();
		vi.unstubAllGlobals();
	} );

	function render( conversation: Conversation ) {
		const chat: AiChatState = {
			conversation,
			isResponding: conversation.messages.some(
				( message ) =>
					message.role === 'assistant' &&
					message.status === 'streaming'
			),
			send: vi.fn(),
			stop: vi.fn(),
			reset,
		};
		act( () =>
			root.render(
				<AiChat ai={ ai } chat={ chat } selectionSummary={ null } />
			)
		);
	}

	it( 'asks to start a new conversation once it has grown long', () => {
		render( conversationWith( 300000 ) );
		expect( container.textContent ).toContain( NOTICE );
		const button = [ ...container.querySelectorAll( 'button' ) ].find(
			( element ) => element.textContent === 'New conversation'
		);
		act( () => button!.click() );
		expect( reset ).toHaveBeenCalled();
	} );

	it( 'does not ask while the conversation is short', () => {
		render( conversationWith( 1000 ) );
		expect( container.textContent ).not.toContain( NOTICE );
	} );

	it( 'does not ask while an answer streams', () => {
		render( conversationWith( 300000, 'streaming' ) );
		expect( container.textContent ).not.toContain( NOTICE );
	} );
} );
