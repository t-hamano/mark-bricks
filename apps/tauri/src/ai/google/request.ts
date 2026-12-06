/**
 * External dependencies
 */
import type { AiEdit, AiMessage } from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import { getEffort, type ToolOutput } from '../provider';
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

export type FunctionCall = {
	id?: string;
	name: string;
	args?: unknown;
};

/**
 * A part of a message. Parts the model wrote are sent back as the API sent
 * them, with their thought signatures.
 */
export type Part = {
	text?: string;
	thought?: boolean;
	thoughtSignature?: string;
	functionCall?: FunctionCall;
	functionResponse?: {
		id?: string;
		name: string;
		response: { result: string } | { error: string };
	};
	[ key: string ]: unknown;
};

export type Content = {
	role: 'user' | 'model';
	parts: Part[];
};

export type RequestBody = {
	/**
	 * The API names the model in the URL. The native side takes it out of
	 * the body to build the URL.
	 */
	model: string;
	systemInstruction: { parts: [ { text: string } ] };
	contents: Content[];
	tools: unknown[];
	toolConfig: {
		functionCallingConfig: { mode: 'AUTO' | 'NONE' };
	};
	generationConfig: {
		thinkingConfig: { includeThoughts: true; thinkingLevel?: string };
	};
};

const TOOLS = {
	functionDeclarations: [
		{
			name: EDIT_TOOL_NAME,
			description: EDIT_TOOL_DESCRIPTION,
			parametersJsonSchema: EDIT_TOOL_SCHEMA,
		},
		...READ_TOOLS.map( ( tool ) => ( {
			name: tool.name,
			description: tool.description,
			parametersJsonSchema: tool.schema,
		} ) ),
	],
};

/**
 * Builds the message with the results of the model's tool calls.
 *
 * @param calls   The model's calls of the tools.
 * @param outputs For each call, in order, what goes back to the model.
 *                Defaults to the edits being applied.
 */
export function toToolResponses(
	calls: FunctionCall[],
	outputs?: ToolOutput[]
): Content {
	return {
		role: 'user',
		parts: calls.map( ( call, index ) => {
			const { text, isError } = outputs?.[ index ] ?? {
				text: EDIT_RESULT,
				isError: false,
			};
			return {
				functionResponse: {
					...( call.id ? { id: call.id } : {} ),
					name: call.name,
					response: isError ? { error: text } : { result: text },
				},
			};
		} ),
	};
}

/**
 * Builds the function calls and their responses that stand for the edits
 * of an earlier answer.
 *
 * @param edits The edits the model made.
 */
function toEditContents( edits: AiEdit[] ): Content[] {
	const calls: FunctionCall[] = edits.map( ( edit ) => ( {
		name: EDIT_TOOL_NAME,
		args: toToolInput( edit ),
	} ) );
	return [
		{
			role: 'model',
			parts: calls.map( ( call ) => ( { functionCall: call } ) ),
		},
		toToolResponses( calls ),
	];
}

/**
 * Adds a message to the contents. A message of the same role as the one
 * before it joins that one.
 *
 * @param contents The contents.
 * @param content  The message.
 */
function append( contents: Content[], content: Content ) {
	const last = contents[ contents.length - 1 ];
	if ( last && last.role === content.role ) {
		last.parts.push( ...content.parts );
	} else {
		contents.push( { role: content.role, parts: [ ...content.parts ] } );
	}
}

/**
 * Converts the editor's conversation to the Gemini API's contents.
 *
 * Only the text and the edits of earlier answers are kept. An answer that
 * edited the document becomes its text, the function calls, and their
 * responses, as the model says what it changes before it edits.
 *
 * @param messages     The conversation, ending with the user's new message.
 * @param continuation The messages that continue the answer after its edit.
 */
export function toContents(
	messages: AiMessage[],
	continuation: Content[] = []
): Content[] {
	const contents: Content[] = [];
	messages.forEach( ( message ) => {
		if ( message.role === 'user' ) {
			append( contents, {
				role: 'user',
				parts: [ { text: message.text } ],
			} );
			return;
		}
		if ( message.text ) {
			append( contents, {
				role: 'model',
				parts: [ { text: message.text } ],
			} );
		}
		if ( message.edits?.length ) {
			toEditContents( message.edits ).forEach( ( content ) =>
				append( contents, content )
			);
		}
	} );
	continuation.forEach( ( content ) => append( contents, content ) );
	return contents;
}

/**
 * The thinking level of a request with the model: its effort, when the
 * list of models sets one.
 *
 * @param model The model's id.
 */
function thinkingLevelOf( model: string ) {
	const effort = getEffort( MODELS, model );
	return effort ? { thinkingLevel: effort } : {};
}

/**
 * Builds the body of a streamed Gemini API request.
 *
 * @param options            The request.
 * @param options.model      The model to use.
 * @param options.system     The system prompt.
 * @param options.contents   The conversation.
 * @param options.allowTools Whether the model may call the edit tool.
 */
export function buildRequestBody( {
	model,
	system,
	contents,
	allowTools = true,
}: {
	model: string;
	system: string;
	contents: Content[];
	allowTools?: boolean;
} ): RequestBody {
	return {
		model,
		systemInstruction: { parts: [ { text: system } ] },
		contents,
		// The tools stay declared when they may no longer be called, so the
		// request keeps the same tools as the one before it.
		tools: [ TOOLS ],
		toolConfig: {
			functionCallingConfig: { mode: allowTools ? 'AUTO' : 'NONE' },
		},
		generationConfig: {
			// The thoughts are not shown, but they tell when the model
			// thinks. The thinking level is the model's effort, from the
			// list of models.
			thinkingConfig: {
				includeThoughts: true,
				...thinkingLevelOf( model ),
			},
		},
	};
}
