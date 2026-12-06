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
import type { AiProviderAdapter, ProviderAnswer } from './provider';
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
function describeInvalidEdit(
	editCall: NonNullable< ProviderAnswer[ 'editCall' ] >
): string {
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
 * When the model edits the document, the edit is reported, and the
 * conversation continues in another request so that the model can say
 * what it changed. That request does not allow another edit, unless the
 * edit failed, for example because its text to replace was not in the
 * document, or its input did not match the tool: then the model may try
 * again, up to `MAX_EDIT_ATTEMPTS` edits in all.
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
		let hasText = false;
		const onText = ( text: string ) => {
			hasText = true;
			onEvent( { type: 'text', text } );
		};
		const onActivity = ( activity: AiActivity ) =>
			onEvent( { type: 'activity', activity } );

		let continuation: unknown[] | undefined;
		let allowEditTool = true;
		let attempts = 0;
		while ( true ) {
			// Separate the text before an edit from the text after it.
			let needsSeparator = hasText;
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
			if ( ! answer.editCall || ! allowEditTool ) {
				return;
			}
			const edit = toEdit( answer.editCall.input );
			attempts++;
			// An edit that cannot be read goes back to the model as a
			// failed edit, so that it can correct it.
			const result: AiEditResult | void = edit
				? onEvent( { type: 'edit', edit } )
				: {
						status: 'failed',
						reason: describeInvalidEdit( answer.editCall ),
					};

			if ( signal.aborted ) {
				throw new DOMException(
					'The answer was stopped.',
					'AbortError'
				);
			}

			// After a failed edit, the model may correct it and try again.
			const error =
				result?.status === 'failed' ? result.reason : undefined;
			continuation = [
				...( continuation ?? [] ),
				...answer.continuation( error ),
			];
			allowEditTool = !! error && attempts < MAX_EDIT_ATTEMPTS;
		}
	};
}
