/**
 * Internal dependencies
 */
import { getDefaultModel, type AiModel } from '../provider';

/**
 * The Gemini models the assistant can use, newest and most capable first.
 * The models with an effort think at a low level, which keeps the answers
 * fast and their cost down. The others use their own default.
 */
export const MODELS: AiModel[] = [
	{
		id: 'gemini-4-carbon',
		effort: 'low', // Default: medium.
	},
	{
		id: 'gemini-4-argon',
		effort: 'low', // Default: medium.
	},
	{
		id: 'gemini-4-neon',
		effort: 'low', // Default: high.
	},
	{
		id: 'gemini-4-hydrogen',
		isDefault: true,
		effort: 'low', // Default: high.
	},
	{
		id: 'gemini-3.5-flash-lite',
	},
];

export const DEFAULT_MODEL = getDefaultModel( MODELS );
