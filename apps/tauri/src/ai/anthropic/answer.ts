/**
 * External dependencies
 */
import type { AiActivity } from '@mark-bricks/editor/ai';
import { EDIT_RESULT } from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import { lengthLimitError, refusalError } from '../error';
import type { ProviderAnswer } from '../provider';
import { createMessageStream, type StreamedMessage } from './message-stream';
import {
	EDIT_TOOL_NAME,
	type ContentBlock,
	type MessageParam,
	type ToolUseBlock,
} from './request';

/**
 * Reads a streamed Messages API answer. See `AiProviderAdapter.readAnswer`.
 *
 * @param onText     Called with each piece of the answer's text.
 * @param onActivity Called when the model starts to think, or to edit.
 */
export function readAnswer(
	onText: ( text: string ) => void,
	onActivity: ( activity: AiActivity ) => void
) {
	const message = createMessageStream( onText, onActivity );
	return {
		handle: message.handle,
		finish: (): ProviderAnswer => toAnswer( message.finish() ),
	};
}

function toAnswer( message: StreamedMessage ): ProviderAnswer {
	if ( message.stopReason === 'refusal' ) {
		throw refusalError();
	}
	if ( message.stopReason === 'max_tokens' ) {
		throw lengthLimitError();
	}
	const content = toEchoContent( message.content );
	// A tool use from before a switch to a fallback model does not count.
	const toolUses =
		message.stopReason === 'tool_use'
			? content.filter(
					( block ): block is ToolUseBlock =>
						block.type === 'tool_use' &&
						( block as ToolUseBlock ).name === EDIT_TOOL_NAME
				)
			: [];
	const { usage } = message;
	if ( ! toolUses.length ) {
		return { editCalls: [], continuation: () => [], usage };
	}
	const continuation = (
		errors: ( string | undefined )[]
	): MessageParam[] => [
		{ role: 'assistant', content },
		{
			role: 'user',
			content: toolUses.map( ( toolUse, index ) => {
				const error = errors[ index ];
				return {
					type: 'tool_result',
					tool_use_id: toolUse.id,
					content: error ?? EDIT_RESULT,
					...( error ? { is_error: true } : {} ),
				};
			} ),
		},
	];
	return {
		editCalls: toolUses.map( ( toolUse ) => {
			const invalidJson = message.invalidInputs.get( toolUse.id );
			return invalidJson === undefined
				? { input: toolUse.input }
				: { input: undefined, invalidJson };
		} ),
		continuation,
		usage,
	};
}

/**
 * Prepares the model's answer to be sent back with the tool's result.
 * Blocks stay as the API sent them, including thinking blocks, which the
 * API needs to continue the same answer. Empty text blocks are left out,
 * since the API rejects them.
 *
 * After the API switched to a fallback model mid-answer, the thinking and
 * tool use blocks from before the switch are left out, and so are the
 * `fallback` blocks themselves.
 *
 * @param content The answer's content blocks.
 */
export function toEchoContent( content: ContentBlock[] ): ContentBlock[] {
	let lastFallback = -1;
	content.forEach( ( block, index ) => {
		if ( block.type === 'fallback' ) {
			lastFallback = index;
		}
	} );
	return content.filter( ( block, index ) => {
		if ( block.type === 'fallback' ) {
			return false;
		}
		if ( block.type === 'text' ) {
			return !! ( block as { text?: string } ).text;
		}
		if (
			index < lastFallback &&
			[ 'thinking', 'redacted_thinking', 'tool_use' ].includes(
				block.type
			)
		) {
			return false;
		}
		return true;
	} );
}
