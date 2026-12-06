/**
 * Internal dependencies
 */
import { getDefaultModel, type AiModel } from '../provider';

/**
 * The OpenAI models the assistant can use, newest and most capable first.
 * Each one reasons with low effort, which keeps the answers fast and their
 * cost down.
 */
export const MODELS: AiModel[] = [
	{
		id: 'gpt-6.2-astra',
		effort: 'low', // Default: not documented.
	},
	{
		id: 'gpt-6.2-sol',
		isDefault: true,
		effort: 'low', // Default: not documented.
	},
	{
		id: 'gpt-6.1-terra',
		effort: 'low', // Default: medium.
	},
	{
		id: 'gpt-6-luna',
		effort: 'low', // Default: medium.
	},
];

export const DEFAULT_MODEL = getDefaultModel( MODELS );
