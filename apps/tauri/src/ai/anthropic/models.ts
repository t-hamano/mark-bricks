/**
 * Internal dependencies
 */
import { getDefaultModel, type AiModel } from '../provider';

/**
 * The Claude models the assistant can use, newest and most capable first.
 * Each one reasons with low effort, which keeps the answers fast and their
 * cost down.
 */
export const MODELS: AiModel[] = [
	{
		id: 'claude-fable-5-2',
		effort: 'low', // Default: high.
	},
	{
		id: 'claude-opus-5-5',
		effort: 'low', // Default: medium.
	},
	{
		id: 'claude-sonnet-5-5',
		isDefault: true,
		effort: 'low', // Default: high.
	},
	{
		id: 'claude-haiku-5-5',
		effort: 'low', // Default: medium.
	},
];

export const DEFAULT_MODEL = getDefaultModel( MODELS );
