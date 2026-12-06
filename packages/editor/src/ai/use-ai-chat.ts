/**
 * External dependencies
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';

/**
 * Internal dependencies
 */
import {
	conversationReducer,
	createConversation,
	getLastSeenDocument,
	toAiMessages,
	toUserText,
	type Conversation,
	type DocumentSnapshot,
} from './conversation';
import { applyChange, buildMessageContext } from './document-context';
import { readDocument as answerRead } from './document-outline';
import type { EditTarget } from './edit-target';
import { buildSystemPrompt } from './prompt';
import type { AiEditResult, AiPlatform, AiRead } from './types';

type EditorMode = 'visual' | 'text';

/**
 * What the model is told when it edits the selection again in an answer
 * that already changed it.
 */
const SELECTION_CHANGED =
	'An earlier edit in this answer already changed the selection. Use "replace_text" for further changes.';

type UseAiChatArgs = {
	ai: AiPlatform | undefined;
	editorMode: EditorMode;
	/**
	 * Creates the edit target for the active editor mode from the current
	 * selection, or returns `null` when the editor cannot provide one.
	 */
	createTarget: () => EditTarget | null;
};

export type AiChat = {
	conversation: Conversation;
	isResponding: boolean;
	send: ( text: string ) => void;
	stop: () => void;
	reset: () => void;
};

/**
 * Joins text that arrives in many small pieces, and passes it on once per
 * frame, so the chat does not render for each piece.
 *
 * Other changes to the conversation are made after committing the buffered
 * text, so they come after the text that arrived before them.
 *
 * @param onCommit Receives the joined text.
 * @return Functions that add text, commit the buffered text now, and drop it.
 */
function useFrameBufferedText( onCommit: ( text: string ) => void ) {
	const pendingTextRef = useRef( '' );
	const frameRef = useRef< number | null >( null );
	const discard = useCallback( () => {
		if ( frameRef.current !== null ) {
			cancelAnimationFrame( frameRef.current );
			frameRef.current = null;
		}
		pendingTextRef.current = '';
	}, [] );
	const commit = useCallback( () => {
		const text = pendingTextRef.current;
		discard();
		if ( text ) {
			onCommit( text );
		}
	}, [ discard, onCommit ] );
	const add = useCallback(
		( text: string ) => {
			pendingTextRef.current += text;
			if ( frameRef.current === null ) {
				frameRef.current = requestAnimationFrame( commit );
			}
		},
		[ commit ]
	);
	return { add, commit, discard };
}

/**
 * Runs a conversation with the AI assistant. The selection is captured when
 * a message is sent, and the model's edits are applied to it as they arrive.
 * An edit is dropped when the editor mode changed after the message was
 * sent.
 *
 * The first message carries the whole document, and later ones only the
 * lines the user changed since the last answer, so the conversation grows
 * at its end only and the prompt cache covers what came before.
 *
 * @param args              Arguments.
 * @param args.ai           The host's connection to the model.
 * @param args.editorMode   The active editor mode.
 * @param args.createTarget Creates the edit target for the active mode.
 * @return The conversation and the actions on it.
 */
export function useAiChat( {
	ai,
	editorMode,
	createTarget,
}: UseAiChatArgs ): AiChat {
	const [ conversation, dispatch ] = useReducer(
		conversationReducer,
		undefined,
		createConversation
	);
	const messagesRef = useRef( conversation.messages );
	messagesRef.current = conversation.messages;
	const editorModeRef = useRef( editorMode );
	editorModeRef.current = editorMode;
	const controllerRef = useRef< AbortController | null >( null );
	// Reads the document when the answer being streamed ends.
	const readDocumentRef = useRef<
		( () => DocumentSnapshot | undefined ) | null
	>( null );

	const appendText = useCallback(
		( text: string ) => dispatch( { type: 'APPEND_TEXT', text } ),
		[]
	);
	const {
		add: addTextToBuffer,
		commit: commitBufferedText,
		discard: discardBufferedText,
	} = useFrameBufferedText( appendText );

	const send = useCallback(
		( text: string ) => {
			const message = text.trim();
			if ( ! ai || ! message || controllerRef.current ) {
				return;
			}
			const target = createTarget();
			const mode = editorModeRef.current;
			const context = target?.getContext() ?? null;
			const messageContext = context
				? buildMessageContext(
						context,
						getLastSeenDocument( messagesRef.current, mode )
					)
				: undefined;
			const messages = [
				...toAiMessages( messagesRef.current ),
				{
					role: 'user' as const,
					text: toUserText( message, messageContext ),
				},
			];
			const controller = new AbortController();
			controllerRef.current = controller;
			// The document as the model knows it: as sent, with the model's
			// edits. Changes the user makes while the answer streams are left
			// out, so the next message tells the model about them.
			let seenDocument = context?.document;
			// Whether an edit of this answer replaced the selection or
			// inserted after it. Later edits then change the text they name.
			let hasChangedSelection = false;
			const readDocument = () =>
				seenDocument === undefined
					? undefined
					: { editorMode: mode, document: seenDocument };
			readDocumentRef.current = readDocument;
			commitBufferedText();
			dispatch( {
				type: 'START',
				text: message,
				context: messageContext,
			} );

			// Once the user stops the answer or starts a new conversation, the
			// request's late events and result are ignored.
			const isCurrent = () =>
				controllerRef.current === controller &&
				! controller.signal.aborted;

			ai.chat( {
				system: buildSystemPrompt( context?.document ?? null ),
				messages,
				signal: controller.signal,
				// The model reads the document as it is now, with its edits.
				...( target
					? {
							read: ( read: AiRead ) =>
								editorModeRef.current === mode
									? answerRead( target.getDocument(), read )
									: {
											status: 'failed' as const,
											reason: 'The document is no longer available.',
										},
						}
					: {} ),
				onEvent( event ) {
					if ( ! isCurrent() ) {
						return;
					}
					if ( event.type === 'text' ) {
						addTextToBuffer( event.text );
						return;
					}
					if ( event.type === 'discard_text' ) {
						commitBufferedText();
						dispatch( { type: 'DISCARD_TEXT', text: event.text } );
						return;
					}
					if ( event.type === 'usage' ) {
						commitBufferedText();
						dispatch( { type: 'USAGE', usage: event.usage } );
						return;
					}
					if ( event.type === 'activity' ) {
						commitBufferedText();
						dispatch( {
							type: 'ACTIVITY',
							activity: event.activity,
						} );
						return;
					}
					const canApply = target && editorModeRef.current === mode;
					const before = canApply ? target.getDocument() : '';
					let result: AiEditResult;
					if ( ! canApply ) {
						result = { status: 'dropped' };
					} else if (
						hasChangedSelection &&
						event.edit.action !== 'replace_text'
					) {
						// The selection the message was sent with is no
						// longer as it was.
						result = {
							status: 'failed',
							reason: SELECTION_CHANGED,
						};
					} else {
						result = target.apply( event.edit );
					}
					if (
						result.status === 'applied' &&
						event.edit.action !== 'replace_text'
					) {
						hasChangedSelection = true;
					}
					if (
						canApply &&
						result.status === 'applied' &&
						seenDocument !== undefined
					) {
						// When the edit does not fit, the next message sends
						// the whole document.
						seenDocument =
							applyChange(
								seenDocument,
								before,
								target.getDocument()
							) ?? undefined;
					}
					// The model tries again after a failed edit, so the
					// answer shows only the edit that changed the document,
					// or that was dropped.
					if ( result.status !== 'failed' ) {
						commitBufferedText();
						dispatch( {
							type: 'EDIT',
							edit: event.edit,
							applied: result.status === 'applied',
						} );
					}
					return result;
				},
			} )
				.then(
					() => {
						if ( isCurrent() ) {
							commitBufferedText();
							dispatch( {
								type: 'FINISH',
								status: 'done',
								documentAfter: readDocument(),
							} );
						}
					},
					( error: unknown ) => {
						if ( isCurrent() ) {
							commitBufferedText();
							dispatch( {
								type: 'FINISH',
								status: 'error',
								error:
									error instanceof Error
										? error.message
										: String( error ),
							} );
						}
					}
				)
				.finally( () => {
					if ( controllerRef.current === controller ) {
						controllerRef.current = null;
					}
				} );
		},
		[ ai, createTarget, addTextToBuffer, commitBufferedText ]
	);

	const stop = useCallback( () => {
		const controller = controllerRef.current;
		if ( ! controller ) {
			return;
		}
		controllerRef.current = null;
		controller.abort();
		commitBufferedText();
		dispatch( {
			type: 'FINISH',
			status: 'stopped',
			documentAfter: readDocumentRef.current?.(),
		} );
	}, [ commitBufferedText ] );

	const reset = useCallback( () => {
		const controller = controllerRef.current;
		controllerRef.current = null;
		controller?.abort();
		discardBufferedText();
		dispatch( { type: 'RESET' } );
	}, [ discardBufferedText ] );

	// Abandon the answer when the editor closes, so its late edits do not
	// reach a document that is gone.
	useEffect(
		() => () => {
			const controller = controllerRef.current;
			controllerRef.current = null;
			controller?.abort();
			discardBufferedText();
		},
		[ discardBufferedText ]
	);

	const last = conversation.messages[ conversation.messages.length - 1 ];
	const isResponding =
		last?.role === 'assistant' && last.status === 'streaming';

	return { conversation, isResponding, send, stop, reset };
}
