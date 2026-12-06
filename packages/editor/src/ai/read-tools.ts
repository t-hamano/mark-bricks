/**
 * Internal dependencies
 */
import type { AiActivity, AiRead } from './types';

/**
 * A tool the model reads the document with. Every provider declares it the
 * same way, in its own format, together with the edit tool.
 */
export type ReadTool = {
	name: AiRead[ 'tool' ];
	description: string;
	schema: object;
};

export const READ_LINES_TOOL: ReadTool = {
	name: 'read_lines',
	description:
		'Returns the lines of the document from "start" to "end", as it is now, each with its number and a tab before it. Use it to read the parts of a long document that you only know from <outline>, before you edit them.',
	schema: {
		type: 'object',
		properties: {
			start: {
				type: 'integer',
				description: 'The number of the first line to read.',
			},
			end: {
				type: 'integer',
				description: 'The number of the last line to read.',
			},
		},
		required: [ 'start', 'end' ],
		additionalProperties: false,
	},
};

export const FIND_TEXT_TOOL: ReadTool = {
	name: 'find_text',
	description:
		'Searches the document as it is now for text, ignoring case, and returns each line that has it, with its number and a tab before it. Use it to find the parts of a long document to read or edit.',
	schema: {
		type: 'object',
		properties: {
			query: {
				type: 'string',
				description: 'The text to search for, within one line.',
			},
		},
		required: [ 'query' ],
		additionalProperties: false,
	},
};

/**
 * The tools the model reads the document with.
 */
export const READ_TOOLS = [ READ_LINES_TOOL, FIND_TEXT_TOOL ];

/**
 * Tells whether a tool reads the document.
 *
 * @param name The tool's name.
 */
export function isReadTool( name: unknown ): boolean {
	return READ_TOOLS.some( ( tool ) => tool.name === name );
}

/**
 * What the model does while it writes a tool's call, so the user sees
 * whether it reads or edits the document.
 *
 * @param name The tool's name.
 */
export function getToolActivity( name: unknown ): AiActivity {
	return isReadTool( name ) ? 'reading' : 'editing';
}

/**
 * Checks the input of a read tool's call.
 *
 * @param name  The tool's name.
 * @param input The call's parsed input.
 * @return The request, or `null` when the input does not match the tool.
 */
export function toRead( name: unknown, input: unknown ): AiRead | null {
	const { start, end, query } = ( input ?? {} ) as Record< string, unknown >;
	if ( name === READ_LINES_TOOL.name ) {
		return Number.isInteger( start ) && Number.isInteger( end )
			? {
					tool: 'read_lines',
					start: start as number,
					end: end as number,
				}
			: null;
	}
	if ( name === FIND_TEXT_TOOL.name ) {
		return typeof query === 'string' && query.trim()
			? { tool: 'find_text', query: query.trim() }
			: null;
	}
	return null;
}

/**
 * What the model is told when its call of a read tool does not match the
 * tool's parameters.
 */
export const INVALID_READ = `Call ${ READ_LINES_TOOL.name } with "start" and "end" set to line numbers, or ${ FIND_TEXT_TOOL.name } with "query" set to the text to search for.`;
