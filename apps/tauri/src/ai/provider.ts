/**
 * External dependencies
 */
import type { AiActivity, AiMessage, AiUsage } from '@mark-bricks/editor/ai';
import { EDIT_TOOL_NAME, isReadTool } from '@mark-bricks/editor/ai';

/**
 * Internal dependencies
 */
import type { AiError } from './error';

/**
 * A model the assistant can use.
 */
export type AiModel = {
	id: string;
	/**
	 * Whether the model is used when none is chosen. One model of each
	 * provider is the default.
	 */
	isDefault?: boolean;
	/**
	 * How much the model reasons before it answers, sent with each request.
	 * Omitted for a model that does not take it, which then uses its own
	 * default.
	 */
	effort?: 'low' | 'medium' | 'high';
};

/**
 * Finds the default model of a list.
 *
 * @param models The models, one of them the default.
 * @return The default model's id.
 */
export function getDefaultModel( models: AiModel[] ): string {
	const model = models.find( ( option ) => option.isDefault ) ?? models[ 0 ];
	return model.id;
}

/**
 * Finds the reasoning effort of a model.
 *
 * @param models The models.
 * @param id     The model's id.
 * @return The effort, or `undefined` when the model has none set.
 */
export function getEffort( models: AiModel[], id: string ) {
	return models.find( ( model ) => model.id === id )?.effort;
}

/**
 * A call of the edit tool or a read tool, as the provider read it.
 */
export type ToolCall = { name: string; input: unknown; invalidJson?: string };

/**
 * What goes back to the model for a tool call: the edit's result, or what
 * the model read, and whether the call failed.
 */
export type ToolOutput = { text: string; isError: boolean };

/**
 * Tells whether the model's call is of one of the assistant's tools. Calls
 * of other tools are left out of the answer.
 *
 * @param name The tool's name.
 */
export function isAssistantTool( name: unknown ): boolean {
	return name === EDIT_TOOL_NAME || isReadTool( name );
}

/**
 * A finished answer, as the provider read it.
 */
export type ProviderAnswer = {
	/**
	 * The model's calls of the tools, in order. Empty when it made none.
	 * `input` is `undefined` when it could not be parsed, and
	 * `invalidJson` then holds its text when the provider has it.
	 */
	toolCalls: ToolCall[];
	/**
	 * Builds what follows the conversation to continue the answer after
	 * its tool calls: the answer, and the tools' results, in the
	 * provider's own format.
	 *
	 * @param outputs For each call, in order, what goes back to the model.
	 */
	continuation: ( outputs: ToolOutput[] ) => unknown[];
	/**
	 * The tokens the request used, when the provider reported them.
	 */
	usage?: AiUsage;
};

/**
 * What the assistant needs from an AI provider. Each provider implements
 * it in its own folder, and `providers.ts` lists them. The conversation
 * itself, with the edit in its middle, is the same for every provider, in
 * `chat.ts`.
 */
export type AiProviderAdapter = {
	/**
	 * The provider's name, which is not translated.
	 */
	name: string;
	/**
	 * The models the assistant can use, in the order the settings list them.
	 */
	models: AiModel[];
	/**
	 * The model used when none is chosen.
	 */
	defaultModel: string;
	/**
	 * How the provider's API keys start, for the input's placeholder.
	 */
	keyPlaceholder: string;
	/**
	 * The page of the provider's console where API keys are created.
	 */
	keyUrl: string;
	/**
	 * The page of the provider's console that shows the tokens used and
	 * what they cost, including use outside the app.
	 */
	usageUrl: string;
	/**
	 * Builds the body of a streamed request.
	 *
	 * @param options              The request.
	 * @param options.model        The model to use.
	 * @param options.system       The system prompt.
	 * @param options.messages     The conversation, ending with the user's
	 *                             new message.
	 * @param options.continuation The `continuation` of the answers that
	 *                             called the tools, when the request
	 *                             continues them.
	 * @param options.allowTools   Whether the model may call the tools.
	 *                             Defaults to `true`.
	 */
	buildRequest: ( options: {
		model: string;
		system: string;
		messages: AiMessage[];
		continuation?: unknown[];
		allowTools?: boolean;
	} ) => object;
	/**
	 * Reads a streamed answer from the payloads of its server-sent events.
	 * `finish` throws when the answer did not end normally.
	 *
	 * @param onText     Called with each piece of the answer's text.
	 * @param onActivity Called when the model starts to think, or to write
	 *                   a tool call.
	 */
	readAnswer: (
		onText: ( text: string ) => void,
		onActivity: ( activity: AiActivity ) => void
	) => {
		handle: ( data: unknown ) => void;
		finish: () => ProviderAnswer;
	};
	/**
	 * Builds the error for a response that failed with an HTTP status.
	 *
	 * @param status The HTTP status.
	 * @param body   The response's body.
	 */
	createHttpError: ( status: number, body: string ) => AiError;
};
