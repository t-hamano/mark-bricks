/**
 * External dependencies
 */
import { describe, expect, it } from 'vitest';

/**
 * Internal dependencies
 */
// @ts-expect-error -- A JavaScript module without types.
import { combineRuns, readEvalSet, summarize } from '../record.mjs';

const usage = ( inputTokens: number ) => ( {
	inputTokens,
	cachedInputTokens: 100,
	outputTokens: 50,
	requests: 1,
	retries: 0,
} );

const item = ( name: string, inputTokens: number, success = true ) => ( {
	testCase: { description: name },
	success,
	gradingResult: {
		componentResults: [
			{ assertion: { metric: 'edited' }, pass: success },
		],
	},
	response: {
		metadata: {
			result: { model: 'claude-sonnet-5-5', usage: usage( inputTokens ) },
		},
	},
} );

describe( 'readEvalSet', () => {
	it( 'reads the version from the description', () => {
		expect( readEvalSet( 'AI assistant evaluation, eval set v1' ) ).toBe(
			'v1'
		);
	} );
} );

describe( 'summarize', () => {
	it( 'records each case once, with the average of its runs', () => {
		const run = summarize(
			{
				evalId: 'eval-1',
				config: { description: 'eval set v1' },
				results: {
					timestamp: '2026-12-06T00:00:00.000Z',
					results: [
						item( 'A', 10 ),
						item( 'A', 20 ),
						item( 'B', 5 ),
					],
				},
			},
			{ commit: 'abc', dirty: false }
		);
		expect( run ).toMatchObject( {
			evalSet: 'v1',
			model: 'claude-sonnet-5-5',
			runs: 2,
			passed: 2,
			total: 2,
		} );
		expect( run.cases[ 0 ] ).toMatchObject( {
			case: 'A',
			runs: 2,
			passes: 2,
			inputTokens: 15,
			totalInputTokens: 115,
			checks: { edited: true },
		} );
		expect( run.totals.inputTokens ).toBe( 20 );
	} );
} );

describe( 'combineRuns', () => {
	it( 'fails a case when one of its runs failed', () => {
		expect(
			combineRuns( [
				{
					case: 'A',
					pass: true,
					checks: { edited: true },
					...usage( 1 ),
				},
				{
					case: 'A',
					pass: false,
					checks: { edited: false },
					...usage( 1 ),
				},
			] )
		).toMatchObject( {
			pass: false,
			passes: 1,
			checks: { edited: false },
		} );
	} );
} );
