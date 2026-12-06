/**
 * External dependencies
 */
import type {
	AiActivity,
	AiChatRequest,
	AiEditResult,
} from '@mark-bricks/editor/ai';
import {
	EDIT_ACTIONS,
	EDIT_RESULT,
	EDIT_TOOL_NAME,
	INVALID_READ,
	MAX_EDIT_ATTEMPTS,
	isReadTool,
	toEdit,
	toRead,
} from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import type {
	AiProviderAdapter,
	ProviderAnswer,
	ToolCall,
	ToolOutput,
} from './provider';
import { createSseParser } from './sse';
import type { AiTransport } from './transport-type';

/**
 * What the model is told when its call of the edit tool does not match the
 * tool's parameters.
 */
const INVALID_EDIT = `Call ${ EDIT_TOOL_NAME } with "action" set to one of ${ EDIT_ACTIONS.join(
	', '
) }, "markdown" set to the new content, and "find" set to the text to replace for "replace_text", or empty otherwise.`;

/**
 * In how many requests of an answer the model may call the tools. It reads
 * a long document in steps, so it may need several. One more request
 * follows, in which it answers in text only.
 */
export const MAX_REQUESTS = 10;

/**
 * Tells the model why its tool call could not be read: its JSON, when it
 * is not valid, or else the tool's parameters.
 *
 * @param call    The model's tool call.
 * @param invalid What the model is told about the tool's parameters.
 */
function describeInvalidCall( call: ToolCall, invalid: string ): string {
	return call.invalidJson === undefined
		? invalid
		: JSON.stringify( { INVALID_JSON: call.invalidJson } );
}

/**
 * Runs a call of a read tool.
 *
 * @param call The model's call.
 * @param read Reads the document, when it is available.
 * @return What goes back to the model.
 */
function runRead( call: ToolCall, read: AiChatRequest[ 'read' ] ): ToolOutput {
	const request =
		call.input === undefined ? null : toRead( call.name, call.input );
	if ( ! request ) {
		return {
			text: describeInvalidCall( call, INVALID_READ ),
			isError: true,
		};
	}
	const result = read
		? read( request )
		: {
				status: 'failed' as const,
				reason: 'The document is not available.',
			};
	return result.status === 'done'
		? { text: result.content, isError: false }
		: { text: result.reason, isError: true };
}

export type ChatOptions = {
	provider: AiProviderAdapter;
	transport: AiTransport;
	/**
	 * Defaults to the provider's default model.
	 */
	model?: string;
};

/**
 * Creates the `chat` function of `Platform.ai` for a provider.
 *
 * The model may call the edit tool several times in one answer, and the
 * edits are applied in order. It says what it changes before it calls the
 * tool, so when the edits are applied, the answer ends without another
 * request. When the model wrote nothing before the edits, one was not
 * applied, or it read the document, the text is taken back, and the
 * conversation continues in another request with the tools' results. That
 * request does not allow more tool calls, unless an edit failed, for
 * example because its text to replace was not in the document, or its
 * input did not match the tool: then the model may try again, up to
 * `MAX_EDIT_ATTEMPTS` requests with edits in all. After the model read the
 * document, it may go on reading and editing, in up to `MAX_REQUESTS`
 * requests in all.
 *
 * @param options           The provider, the transport, and the model.
 * @param options.provider
 * @param options.transport
 * @param options.model
 */
export function createChat( {
	provider,
	transport,
	model = provider.defaultModel,
}: ChatOptions ) {
	const streamAnswer = async (
		body: object,
		onText: ( text: string ) => void,
		onActivity: ( activity: AiActivity ) => void,
		signal: AbortSignal
	) => {
		const answer = provider.readAnswer( onText, onActivity );
		const parser = createSseParser( answer.handle );
		await transport( body, parser.push, signal );
		parser.end();
		return answer.finish();
	};

	const reportUsage = (
		{ usage }: ProviderAnswer,
		onEvent: AiChatRequest[ 'onEvent' ]
	) => {
		if ( usage ) {
			onEvent( { type: 'usage', usage } );
		}
	};

	return async function chat( {
		system,
		messages,
		onEvent,
		read,
		signal,
	}: AiChatRequest ): Promise< void > {
		// The text shown so far, and the text of the current request.
		let shownText = '';
		let requestText = '';
		const onText = ( text: string ) => {
			shownText += text;
			requestText += text;
			onEvent( { type: 'text', text } );
		};
		const onActivity = ( activity: AiActivity ) =>
			onEvent( { type: 'activity', activity } );

		let continuation: unknown[] | undefined;
		let allowTools = true;
		let attempts = 0;
		let requests = 0;
		while ( true ) {
			requests++;
			// Separate the text of this request from the text before it.
			let needsSeparator = !! shownText;
			requestText = '';
			const answer = await streamAnswer(
				provider.buildRequest( {
					model,
					system,
					messages,
					continuation,
					allowTools,
				} ),
				( text ) => {
					if ( needsSeparator ) {
						needsSeparator = false;
						onText( '\n\n' );
					}
					onText( text );
				},
				onActivity,
				signal
			);
			reportUsage( answer, onEvent );
			if ( ! answer.toolCalls.length || ! allowTools ) {
				return;
			}
			// The calls run in order: the reads, and the edits, which are
			// applied in order. An edit that cannot be read goes back to the
			// model as a failed edit, so that it can correct it.
			let hasRead = false;
			let hasEdit = false;
			let hasFailedEdit = false;
			let isEditDone = true;
			const outputs = answer.toolCalls.map( ( call ): ToolOutput => {
				if ( isReadTool( call.name ) ) {
					hasRead = true;
					return runRead( call, read );
				}
				hasEdit = true;
				const edit =
					call.name === EDIT_TOOL_NAME ? toEdit( call.input ) : null;
				const result: AiEditResult | void = edit
					? onEvent( { type: 'edit', edit } )
					: {
							status: 'failed',
							reason: describeInvalidCall( call, INVALID_EDIT ),
						};
				if ( result?.status !== 'applied' ) {
					isEditDone = false;
				}
				if ( result?.status === 'failed' ) {
					hasFailedEdit = true;
					return { text: result.reason, isError: true };
				}
				return { text: EDIT_RESULT, isError: false };
			} );
			if ( hasEdit ) {
				attempts++;
			}

			if ( signal.aborted ) {
				throw new DOMException(
					'The answer was stopped.',
					'AbortError'
				);
			}

			// The model said what it changed before the edits, so once
			// they are all applied, the answer is done, and the results do
			// not need to go back to the model.
			if ( ! hasRead && isEditDone && requestText.trim() ) {
				return;
			}
			// Otherwise the results go back, and the text written before
			// the calls is taken back, since it may not match what
			// happened. The model then says what it did again.
			if ( requestText ) {
				shownText = shownText.slice(
					0,
					shownText.length - requestText.length
				);
				onEvent( { type: 'discard_text', text: requestText } );
			}

			continuation = [
				...( continuation ?? [] ),
				...answer.continuation( outputs ),
			];
			// After a failed edit, the model may correct it and try again.
			// After it read the document, it may go on reading and edit.
			allowTools =
				( hasFailedEdit && attempts < MAX_EDIT_ATTEMPTS ) ||
				( hasRead && requests < MAX_REQUESTS );
		}
	};
}
