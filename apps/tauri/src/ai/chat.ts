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
	EDIT_TOOL_NAME,
	MAX_EDIT_ATTEMPTS,
	toEdit,
} from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import type { AiProviderAdapter, EditCall, ProviderAnswer } from './provider';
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
 * Tells the model why its call of the edit tool could not be read: its
 * JSON, when it is not valid, or else the tool's parameters.
 *
 * @param editCall The model's call of the edit tool.
 */
function describeInvalidEdit( editCall: EditCall ): string {
	return editCall.invalidJson === undefined
		? INVALID_EDIT
		: JSON.stringify( { INVALID_JSON: editCall.invalidJson } );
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
 * request. When the model wrote nothing before the edits, or one was not
 * applied, the text is taken back, and the conversation continues in
 * another request so that the model can say what it did. That request
 * does not allow more edits, unless an edit failed, for example because
 * its text to replace was not in the document, or its input did not match
 * the tool: then the model may try again, up to `MAX_EDIT_ATTEMPTS`
 * requests with edits in all.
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
		let allowEditTool = true;
		let attempts = 0;
		while ( true ) {
			// Separate the text of this request from the text before it.
			let needsSeparator = !! shownText;
			requestText = '';
			const answer = await streamAnswer(
				provider.buildRequest( {
					model,
					system,
					messages,
					continuation,
					allowEditTool,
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
			if ( ! answer.editCalls.length || ! allowEditTool ) {
				return;
			}
			attempts++;
			// The edits are applied in order. An edit that cannot be read
			// goes back to the model as a failed edit, so that it can
			// correct it.
			const results = answer.editCalls.map(
				( editCall ): AiEditResult | void => {
					const edit = toEdit( editCall.input );
					return edit
						? onEvent( { type: 'edit', edit } )
						: {
								status: 'failed',
								reason: describeInvalidEdit( editCall ),
							};
				}
			);

			if ( signal.aborted ) {
				throw new DOMException(
					'The answer was stopped.',
					'AbortError'
				);
			}

			// The model said what it changed before the edits, so once
			// they are all applied, the answer is done, and the results do
			// not need to go back to the model.
			if (
				results.every( ( result ) => result?.status === 'applied' ) &&
				requestText.trim()
			) {
				return;
			}
			// Otherwise the result goes back, and the text written before
			// the edit is taken back, since it may not match what happened.
			// The model then says what it did again.
			if ( requestText ) {
				shownText = shownText.slice(
					0,
					shownText.length - requestText.length
				);
				onEvent( { type: 'discard_text', text: requestText } );
			}

			// After a failed edit, the model may correct it and try again.
			const errors = results.map( ( result ) =>
				result?.status === 'failed' ? result.reason : undefined
			);
			continuation = [
				...( continuation ?? [] ),
				...answer.continuation( errors ),
			];
			allowEditTool =
				errors.some( ( error ) => error !== undefined ) &&
				attempts < MAX_EDIT_ATTEMPTS;
		}
	};
}
