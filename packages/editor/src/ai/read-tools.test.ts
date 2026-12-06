/**
 * External dependencies
 */
import { describe, expect, it } from 'vitest';

/**
 * Internal dependencies
 */
import { getToolActivity, isReadTool, toRead } from './read-tools';
import { EDIT_TOOL_NAME } from './edit-tool';

describe( 'toRead', () => {
	it( 'reads the input of each read tool', () => {
		expect( toRead( 'read_lines', { start: 1, end: 5 } ) ).toEqual( {
			tool: 'read_lines',
			start: 1,
			end: 5,
		} );
		expect( toRead( 'find_text', { query: ' Old ' } ) ).toEqual( {
			tool: 'find_text',
			query: 'Old',
		} );
	} );

	it( 'returns null for input that does not match the tool', () => {
		expect( toRead( 'read_lines', { start: '1', end: 5 } ) ).toBeNull();
		expect( toRead( 'read_lines', { start: 1.5, end: 5 } ) ).toBeNull();
		expect( toRead( 'find_text', { query: ' ' } ) ).toBeNull();
		expect( toRead( EDIT_TOOL_NAME, {} ) ).toBeNull();
	} );
} );

describe( 'getToolActivity', () => {
	it( 'tells reading from editing', () => {
		expect( isReadTool( 'read_lines' ) ).toBe( true );
		expect( getToolActivity( 'find_text' ) ).toBe( 'reading' );
		expect( getToolActivity( EDIT_TOOL_NAME ) ).toBe( 'editing' );
	} );
} );
