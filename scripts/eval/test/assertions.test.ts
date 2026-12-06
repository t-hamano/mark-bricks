/**
 * External dependencies
 */
import { describe, expect, it } from 'vitest';

/**
 * Internal dependencies
 */
// @ts-expect-error -- A JavaScript module without types.
import { expected, firstTry, unchanged } from '../assertions.mjs';

const context = ( result: object, extra: object = {} ) => ( {
	metadata: { result },
	vars: { document: 'One.\n' },
	...extra,
} );

describe( 'expected', () => {
	const document = '# Title\n\nOne two.\n\nThree.\n';

	it( 'passes when the document has what the case asks for', () => {
		expect(
			expected(
				'',
				context(
					{ document },
					{
						config: {
							text: [ 'One' ],
							absent: [ 'Four' ],
							order: [ '# Title', 'Three.' ],
							count: { '.': 2 },
						},
					}
				)
			)
		).toMatchObject( { pass: true } );
	} );

	it( 'lists what is wrong', () => {
		expect(
			expected(
				'',
				context(
					{ document },
					{
						config: {
							text: [ 'Four' ],
							absent: [ 'One' ],
							order: [ 'Three.', '# Title' ],
							count: { Three: 2 },
						},
					}
				)
			).reason
		).toBe(
			'missing "Four"; still has "One"; has "Three" 1 times, not 2; "# Title" is not in order'
		);
	} );
} );

describe( 'firstTry', () => {
	it( 'fails when a tool call failed', () => {
		expect(
			firstTry(
				'',
				context( {
					turns: [ { failures: [ 'replace_text: Not found.' ] } ],
				} )
			)
		).toMatchObject( {
			pass: false,
			reason: 'Failed: replace_text: Not found.',
		} );
	} );
} );

describe( 'unchanged', () => {
	it( 'compares the document with the one the case started with', () => {
		expect( unchanged( '', context( { document: 'One.\n' } ) ).pass ).toBe(
			true
		);
		expect( unchanged( '', context( { document: 'Two.\n' } ) ).pass ).toBe(
			false
		);
	} );
} );
