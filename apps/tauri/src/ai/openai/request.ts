/**
 * External dependencies
 */
import type { AiEdit, AiMessage } from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import { getEffort } from '../provider';
import { DEFAULT_MODEL, MODELS } from './models';
import {
	EDIT_RESULT,
	EDIT_TOOL_DESCRIPTION,
	EDIT_TOOL_NAME,
	EDIT_TOOL_SCHEMA,
	READ_TOOLS,
	toToolInput,
} from '@mark-bricks/editor/ai';

export { DEFAULT_MODEL, EDIT_TOOL_NAME };

export type MessageItem = {
	role: 'user' | 'assistant';
	content: string;
};

export type FunctionCallItem = {
	type: 'function_call';
	call_id: string;
	name: string;
	arguments: string;
};

export type FunctionCallOutputItem = {
	type: 'function_call_output';
	call_id: string;
	output: string;
};

/**
 * An item of the model's output that is sent back to the API as is, such as
 * a `reasoning` item with its encrypted content.
 */
export type OutputItem = { type: string; [ key: string ]: unknown };

export type InputItem =
	MessageItem | FunctionCallItem | FunctionCallOutputItem | OutputItem;

export type RequestBody = {
	model: string;
	instructions: string;
	input: InputItem[];
	tools: unknown[];
	tool_choice: 'auto' | 'none';
	parallel_tool_calls: true;
	stream: true;
	store: false;
	include: [ 'reasoning.encrypted_content' ];
	reasoning?: { effort: string };
};

const EDIT_TOOL = {
	type: 'function',
	name: EDIT_TOOL_NAME,
	description: EDIT_TOOL_DESCRIPTION,
	strict: true,
	parameters: EDIT_TOOL_SCHEMA,
};

const TOOLS = [
	EDIT_TOOL,
	...READ_TOOLS.map( ( tool ) => ( {
		type: 'function',
		name: tool.name,
		description: tool.description,
		strict: true,
		parameters: tool.schema,
	} ) ),
];

/**
 * Builds the function call and its output that stand for an edit.
 *
 * @param edit   The edit the model made.
 * @param callId The id that links the call to its output.
 */
export function toEditCallItems( edit: AiEdit, callId: string ) {
	const call: FunctionCallItem = {
		type: 'function_call',
		call_id: callId,
		name: EDIT_TOOL_NAME,
		arguments: JSON.stringify( toToolInput( edit ) ),
	};
	const output: FunctionCallOutputItem = {
		type: 'function_call_output',
		call_id: callId,
		output: EDIT_RESULT,
	};
	return { call, output };
}

/**
 * Converts the editor's conversation to the Responses API's input items.
 *
 * Only the text and the edits of earlier answers are kept. An answer that
 * edited the document becomes its text, the function calls, and their
 * outputs, as the model says what it changes before it edits.
 *
 * @param messages The conversation, ending with the user's new message.
 */
export function toInputItems( messages: AiMessage[] ): InputItem[] {
	const items: InputItem[] = [];
	messages.forEach( ( message, index ) => {
		if ( message.role === 'user' ) {
			items.push( { role: 'user', content: message.text } );
			return;
		}
		if ( message.text ) {
			items.push( { role: 'assistant', content: message.text } );
		}
		const rounds = ( message.edits ?? [] ).map( ( edit, number ) =>
			toEditCallItems( edit, `call_history_${ index }_${ number }` )
		);
		items.push(
			...rounds.map( ( { call } ) => call ),
			...rounds.map( ( { output } ) => output )
		);
	} );
	return items;
}

/**
 * The reasoning settings of a request with the model: its effort, when the
 * list of models sets one.
 *
 * @param model The model's id.
 */
function reasoningOf( model: string ) {
	const effort = getEffort( MODELS, model );
	return effort ? { reasoning: { effort } } : {};
}

/**
 * Builds the body of a streamed Responses API request.
 *
 * @param options            The request.
 * @param options.model      The model to use.
 * @param options.system     The system prompt.
 * @param options.input      The input items.
 * @param options.allowTools Whether the model may call the edit tool.
 */
export function buildRequestBody( {
	model,
	system,
	input,
	allowTools = true,
}: {
	model: string;
	system: string;
	input: InputItem[];
	allowTools?: boolean;
} ): RequestBody {
	return {
		model,
		instructions: system,
		input,
		// The tools stay declared when they may no longer be called, so the
		// request keeps the same tools as the one before it.
		tools: TOOLS,
		tool_choice: allowTools ? 'auto' : 'none',
		// The model may make several edits in one answer, which are applied
		// in order.
		parallel_tool_calls: true,
		stream: true,
		// The conversation is sent in full with each request, so OpenAI
		// does not need to keep it.
		store: false,
		// Since OpenAI does not keep the answer, the model's reasoning
		// comes back encrypted, to be sent with the edit's result.
		include: [ 'reasoning.encrypted_content' ],
		// The model's effort, from the list of models.
		...reasoningOf( model ),
	};
}
