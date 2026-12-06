/**
 * Runs one evaluation case: the conversation the AI assistant has in the
 * text editor, with the assistant's own prompt, document context, chat
 * loop, and Anthropic adapter. Only the editor and the native transport
 * are replaced: the document is a string, and the requests go straight to
 * Anthropic.
 */

/**
 * Internal dependencies
 */
import {
	conversationReducer,
	createConversation,
	getLastSeenDocument,
	toAiMessages,
	toUserText,
	type AssistantChatMessage,
	type Conversation,
	type ConversationAction,
} from '../../packages/editor/src/ai/conversation';
import {
	applyChange,
	buildMessageContext,
} from '../../packages/editor/src/ai/document-context';
import { readDocument } from '../../packages/editor/src/ai/document-outline';
import { buildSystemPrompt } from '../../packages/editor/src/ai/prompt';
import {
	createTextEditTarget,
	type TextRange,
} from '../../packages/editor/src/ai/text-edit-target';
import type {
	AiEdit,
	AiEditResult,
	AiUsage,
} from '../../packages/editor/src/ai/types';
import { EDIT_TOOL_NAME, toEdit } from '../../packages/editor/src/ai/edit-tool';
import { isReadTool, toRead } from '../../packages/editor/src/ai/read-tools';
import { createChat } from '../../apps/tauri/src/ai/chat';
import { anthropic } from '../../apps/tauri/src/ai/anthropic';
import type {
	AiProviderAdapter,
	ToolCall,
} from '../../apps/tauri/src/ai/provider';
import type { AiTransport } from '../../apps/tauri/src/ai/transport-type';

/**
 * The model every case runs with, so results can be compared.
 */
export const MODEL = 'claude-sonnet-5-5';

const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';

// The same headers the app's native side sends, in
// `apps/tauri/src-tauri/src/ai_request.rs`.
const ANTHROPIC_VERSION = '2026-10-21';
const ANTHROPIC_BETAS = 'server-side-fallback-2026-07-01';

/**
 * What the assistant tells the model when it edits the selection again in
 * an answer that already changed it, as `use-ai-chat.ts` does.
 */
const SELECTION_CHANGED =
	'An earlier edit in this answer already changed the selection. Use "replace_text" for further changes.';

/**
 * One case, from the variables of a test in `promptfooconfig.yaml`.
 */
export type EvalCase = {
	/**
	 * What the user writes first.
	 */
	request: string;
	/**
	 * What the user writes after the first answer, for a second turn.
	 */
	followUp?: string;
	/**
	 * The document, as Markdown. It can be empty, as for a new file.
	 */
	document: string;
	/**
	 * What is selected when the first message is sent: the first place of
	 * `text` in the document. Without it, the cursor is at the end of the
	 * document. Later messages are sent with the cursor at the end.
	 */
	select?: { text: string };
};

/**
 * What became of one message of the conversation.
 */
export type TurnResult = {
	request: string;
	/**
	 * The answer's text, as the user sees it.
	 */
	text: string;
	applied: number;
	dropped: number;
	/**
	 * Tool calls that failed and went back to the model, with why.
	 */
	failures: string[];
	/**
	 * What each request of the answer did, in order: `text` when the model
	 * wrote text, `reading` or `editing` for its tool calls, what became of
	 * its edits (`applied`, `failed`, or `dropped`), what it read
	 * (`read`, or `read failed`), `invalid` for a tool call that does not
	 * match its tool, and `discarded` when its text was taken back.
	 */
	requests: string[][];
	usage: AiUsage;
	error?: string;
};

/**
 * What one case produced, which the assertions check.
 */
export type CaseResult = {
	model: string;
	turns: TurnResult[];
	/**
	 * The document after the last answer.
	 */
	document: string;
	usage: Usage;
	/**
	 * Errors of the requests themselves, such as a wrong API key, which
	 * make the case an error rather than a failure.
	 */
	requestErrors: string[];
};

/**
 * The tokens and requests of a case, added up over its turns.
 */
export type Usage = {
	inputTokens: number;
	cachedInputTokens: number;
	outputTokens: number;
	requests: number;
	retries: number;
};

/**
 * Sends the requests straight to Anthropic, as the app's native side does.
 *
 * @param apiKey The API key.
 * @param errors Collects the HTTP errors, which are not the model's.
 */
function createTransport( apiKey: string, errors: string[] ): AiTransport {
	return async ( body, onChunk, signal ) => {
		const response = await fetch( MESSAGES_URL, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'x-api-key': apiKey,
				'anthropic-version': ANTHROPIC_VERSION,
				'anthropic-beta': ANTHROPIC_BETAS,
			},
			body: JSON.stringify( body ),
			signal,
		} );
		if ( ! response.ok || ! response.body ) {
			const text = await response.text();
			errors.push( `${ response.status } ${ text }` );
			throw anthropic.createHttpError( response.status, text );
		}
		const decoder = new TextDecoder();
		for await ( const chunk of response.body ) {
			onChunk( decoder.decode( chunk, { stream: true } ) );
		}
	};
}

/**
 * Reports the tool calls the chat loop cannot read, to the turn being sent.
 */
type InvalidCalls = { report?: ( call: ToolCall ) => void };

/**
 * Tells whether the chat loop can read a tool call, as `createChat` checks
 * it. A call it cannot read goes back to the model as an error, without
 * reaching the edit target or the read callback.
 *
 * @param call The model's tool call.
 */
function isValidCall( call: ToolCall ): boolean {
	if ( isReadTool( call.name ) ) {
		return (
			call.input !== undefined && toRead( call.name, call.input ) !== null
		);
	}
	return call.name === EDIT_TOOL_NAME && toEdit( call.input ) !== null;
}

/**
 * Wraps the provider, so the tool calls the chat loop cannot read are
 * reported.
 *
 * @param provider  The provider.
 * @param onInvalid Called with each call that cannot be read.
 */
function reportInvalidCalls(
	provider: AiProviderAdapter,
	onInvalid: ( call: ToolCall ) => void
): AiProviderAdapter {
	return {
		...provider,
		readAnswer( onText, onActivity ) {
			const answer = provider.readAnswer( onText, onActivity );
			return {
				handle: answer.handle,
				finish() {
					const result = answer.finish();
					result.toolCalls
						.filter( ( call ) => ! isValidCall( call ) )
						.forEach( onInvalid );
					return result;
				},
			};
		},
	};
}

/**
 * A text editor holding the document as a string, as the text edit target
 * sees Monaco.
 *
 * @param document The document.
 */
function createEditor( document: string ) {
	let value = document;
	let selection: TextRange = { start: value.length, end: value.length };
	const trackedRanges: TextRange[] = [];
	return {
		getValue: () => value,
		select( range: TextRange ) {
			selection = range;
		},
		access: {
			getValue: () => value,
			getSelection: () => selection,
			// A range moves with the edits before it, as a Monaco decoration
			// does, and does not grow with text inserted at its edges.
			trackRange( range: TextRange ) {
				const tracked = { ...range };
				trackedRanges.push( tracked );
				return () => ( { ...tracked } );
			},
			replaceRange( range: TextRange, text: string ) {
				value =
					value.slice( 0, range.start ) +
					text +
					value.slice( range.end );
				const shift = text.length - ( range.end - range.start );
				const newEnd = range.start + text.length;
				// Text inserted at a range's edge stays outside it, and an
				// offset in the replaced text stays in the new text.
				const moveStart = ( offset: number ) => {
					if ( offset < range.start ) {
						return offset;
					}
					return offset >= range.end
						? offset + shift
						: Math.min( offset, newEnd );
				};
				const moveEnd = ( offset: number ) => {
					if ( offset <= range.start ) {
						return offset;
					}
					return offset >= range.end
						? offset + shift
						: Math.min( offset, newEnd );
				};
				for ( const tracked of trackedRanges ) {
					tracked.start = moveStart( tracked.start );
					tracked.end = Math.max(
						tracked.start,
						moveEnd( tracked.end )
					);
				}
			},
		},
	};
}

/**
 * Sends one message and waits for the answer, as `useAiChat` does.
 *
 * @param options              The message.
 * @param options.text         What the user writes.
 * @param options.editor       The editor.
 * @param options.conversation The conversation so far.
 * @param options.chat         Sends the conversation to the model.
 * @param options.invalidCalls Reports the tool calls the chat loop cannot
 *                             read.
 * @return The conversation with the answer, and what became of it.
 */
async function sendMessage( {
	text,
	editor,
	conversation,
	chat,
	invalidCalls,
}: {
	text: string;
	editor: ReturnType< typeof createEditor >;
	conversation: Conversation;
	chat: ReturnType< typeof createChat >;
	invalidCalls: InvalidCalls;
} ) {
	let current = conversation;
	const dispatch = ( action: ConversationAction ) => {
		current = conversationReducer( current, action );
	};
	const target = createTextEditTarget( editor.access );
	const context = target.getContext();
	const messageContext = buildMessageContext(
		context,
		getLastSeenDocument( current.messages, 'text' )
	);
	const messages = [
		...toAiMessages( current.messages ),
		{ role: 'user' as const, text: toUserText( text, messageContext ) },
	];
	let seenDocument: string | undefined = context.document;
	let hasChangedSelection = false;
	dispatch( { type: 'START', text, context: messageContext } );

	// Applies an edit, and keeps the document as the model knows it.
	const applyEdit = ( edit: AiEdit ): AiEditResult => {
		const before = target.getDocument();
		const result = target.apply( edit );
		if ( result.status === 'applied' && seenDocument !== undefined ) {
			seenDocument =
				applyChange( seenDocument, before, target.getDocument() ) ??
				undefined;
		}
		return result;
	};

	const turn: Omit< TurnResult, 'text' | 'usage' > = {
		request: text,
		applied: 0,
		dropped: 0,
		failures: [],
		requests: [ [] ],
	};
	// Each request reports its usage when its answer ended, before its
	// tool calls run. What the model writes after that is the next
	// request's.
	let hasEnded = false;
	const note = ( step: string, isModel = false ) => {
		if ( isModel && hasEnded ) {
			hasEnded = false;
			turn.requests.push( [] );
		}
		const steps = turn.requests[ turn.requests.length - 1 ];
		if ( steps[ steps.length - 1 ] !== step ) {
			steps.push( step );
		}
	};

	invalidCalls.report = ( call ) => {
		note( 'invalid' );
		turn.failures.push(
			`${ call.name }: the call does not match the tool`
		);
	};

	try {
		await chat( {
			system: buildSystemPrompt( context.document ),
			messages,
			signal: new AbortController().signal,
			read: ( request ) => {
				const result = readDocument( target.getDocument(), request );
				note( result.status === 'done' ? 'read' : 'read failed' );
				if ( result.status === 'failed' ) {
					turn.failures.push(
						`${ request.tool }: ${ result.reason }`
					);
				}
				return result;
			},
			onEvent( event ) {
				switch ( event.type ) {
					case 'text':
						note( 'text', true );
						dispatch( { type: 'APPEND_TEXT', text: event.text } );
						return;
					case 'discard_text':
						note( 'discarded' );
						dispatch( { type: 'DISCARD_TEXT', text: event.text } );
						return;
					case 'activity':
						if ( event.activity !== 'thinking' ) {
							note( event.activity, true );
						}
						dispatch( {
							type: 'ACTIVITY',
							activity: event.activity,
						} );
						return;
					case 'usage':
						hasEnded = true;
						dispatch( { type: 'USAGE', usage: event.usage } );
						return;
				}
				const result: AiEditResult =
					hasChangedSelection && event.edit.action !== 'replace_text'
						? { status: 'failed', reason: SELECTION_CHANGED }
						: applyEdit( event.edit );
				note( result.status );
				if ( result.status === 'failed' ) {
					turn.failures.push(
						`${ event.edit.action }: ${ result.reason }`
					);
					return result;
				}
				if ( result.status === 'applied' ) {
					turn.applied++;
					if ( event.edit.action !== 'replace_text' ) {
						hasChangedSelection = true;
					}
				} else {
					turn.dropped++;
				}
				dispatch( {
					type: 'EDIT',
					edit: event.edit,
					applied: result.status === 'applied',
				} );
				return result;
			},
		} );
		dispatch( {
			type: 'FINISH',
			status: 'done',
			documentAfter:
				seenDocument === undefined
					? undefined
					: { editorMode: 'text', document: seenDocument },
		} );
	} catch ( error ) {
		dispatch( {
			type: 'FINISH',
			status: 'error',
			error: error instanceof Error ? error.message : String( error ),
		} );
	}

	const answer = current.messages[
		current.messages.length - 1
	] as AssistantChatMessage;
	return {
		conversation: current,
		turn: {
			...turn,
			text: answer.text,
			usage: answer.usage ?? { inputTokens: 0, outputTokens: 0 },
			...( answer.error ? { error: answer.error } : {} ),
		},
	};
}

/**
 * Adds up the usage of the turns. The input tokens the API reports include
 * the cached ones, which are counted apart here.
 *
 * @param turns The turns.
 */
function sumUsage( turns: TurnResult[] ): Usage {
	return turns.reduce(
		( total, turn ) => {
			const cached = turn.usage.cachedInputTokens ?? 0;
			return {
				inputTokens:
					total.inputTokens + turn.usage.inputTokens - cached,
				cachedInputTokens: total.cachedInputTokens + cached,
				outputTokens: total.outputTokens + turn.usage.outputTokens,
				requests:
					total.requests +
					turn.requests.filter( ( steps ) => steps.length ).length,
				retries: total.retries + turn.failures.length,
			};
		},
		{
			inputTokens: 0,
			cachedInputTokens: 0,
			outputTokens: 0,
			requests: 0,
			retries: 0,
		}
	);
}

/**
 * Runs a case: its request, and its follow-up when it has one.
 *
 * @param evalCase          The case.
 * @param options           How to reach the model.
 * @param options.apiKey    The Anthropic API key.
 * @param options.model     The model, `MODEL` unless given.
 * @param options.transport Sends the requests, instead of Anthropic. For
 *                          the tests.
 * @return What the case produced.
 */
export async function runCase(
	evalCase: EvalCase,
	{
		apiKey = '',
		model = MODEL,
		transport,
	}: { apiKey?: string; model?: string; transport?: AiTransport }
): Promise< CaseResult > {
	const requestErrors: string[] = [];
	const invalidCalls: InvalidCalls = {};
	const chat = createChat( {
		provider: reportInvalidCalls( anthropic, ( call ) =>
			invalidCalls.report?.( call )
		),
		transport: transport ?? createTransport( apiKey, requestErrors ),
		model,
	} );
	const editor = createEditor( evalCase.document );
	if ( evalCase.select ) {
		const start = evalCase.document.indexOf( evalCase.select.text );
		if ( start === -1 ) {
			throw new Error(
				`The document does not have the text to select: ${ evalCase.select.text }`
			);
		}
		editor.select( { start, end: start + evalCase.select.text.length } );
	}

	let conversation = createConversation();
	const turns: TurnResult[] = [];
	for ( const text of [ evalCase.request, evalCase.followUp ] ) {
		if ( ! text ) {
			continue;
		}
		const sent = await sendMessage( {
			text,
			editor,
			conversation,
			chat,
			invalidCalls,
		} );
		conversation = sent.conversation;
		turns.push( sent.turn );
		// Later messages are sent with the cursor at the end.
		const end = editor.getValue().length;
		editor.select( { start: end, end } );
		if ( sent.turn.error ) {
			break;
		}
	}
	return {
		model,
		turns,
		document: editor.getValue(),
		usage: sumUsage( turns ),
		requestErrors,
	};
}
