/**
 * Internal dependencies
 */
import type { AiProviderAdapter } from '../provider';
import { createHttpError, PROVIDER_NAME } from './errors';
import { MODELS } from './models';
import {
	buildRequestBody,
	DEFAULT_MODEL,
	toContents,
	type Content,
} from './request';
import { readAnswer } from './response-stream';

/**
 * The Gemini API of Google AI Studio.
 */
export const google: AiProviderAdapter = {
	name: PROVIDER_NAME,
	models: MODELS,
	defaultModel: DEFAULT_MODEL,
	keyPlaceholder: 'AIza…',
	keyUrl: 'https://aistudio.google.com/api-keys',
	usageUrl: 'https://aistudio.google.com/usage',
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
			contents: toContents(
				messages,
				( continuation ?? [] ) as Content[]
			),
			allowEditTool,
		} ),
	readAnswer,
	createHttpError,
};

export { DEFAULT_MODEL };
