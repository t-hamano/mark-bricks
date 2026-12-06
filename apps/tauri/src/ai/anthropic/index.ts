/**
 * Internal dependencies
 */
import type { AiProviderAdapter } from '../provider';
import { readAnswer } from './answer';
import { createHttpError, PROVIDER_NAME } from './errors';
import { MODELS } from './models';
import {
	buildRequestBody,
	DEFAULT_MODEL,
	toMessageParams,
	type MessageParam,
} from './request';

/**
 * The Anthropic Messages API.
 */
export const anthropic: AiProviderAdapter = {
	name: PROVIDER_NAME,
	models: MODELS,
	defaultModel: DEFAULT_MODEL,
	keyPlaceholder: 'sk-ant-…',
	keyUrl: 'https://platform.claude.com/settings/keys',
	usageUrl: 'https://platform.claude.com/usage',
	buildRequest: ( {
		model,
		system,
		messages,
		continuation,
		allowEditTool = true,
	} ) =>
		buildRequestBody( {
			model,
			system,
			messages: [
				...toMessageParams( messages ),
				...( ( continuation ?? [] ) as MessageParam[] ),
			],
			allowEditTool,
		} ),
	readAnswer,
	createHttpError,
};

export { DEFAULT_MODEL };
