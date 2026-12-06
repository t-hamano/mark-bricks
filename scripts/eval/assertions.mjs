/**
 * The checks of the evaluation, for `promptfooconfig.yaml`. Only code
 * decides whether a case passed. No model grades the answers.
 *
 * Each check gets the output and the context promptfoo passes to a
 * JavaScript assertion. Its `metadata.result` is the result printed by
 * `run.mjs`, and its `config` holds the assertion's `config`.
 */

/**
 * The case's result, as `runner.ts` returns it.
 *
 * @param {Object} context The assertion's context.
 * @return {Object} The result.
 */
function getResult( context ) {
	return context.metadata.result;
}

/**
 * Builds a check's result.
 *
 * @param {boolean} pass   Whether the check passed.
 * @param {string}  reason Why.
 * @return {Object} The grading result.
 */
function grade( pass, reason ) {
	return { pass, score: pass ? 1 : 0, reason };
}

/**
 * No tool call failed and had to be tried again, and no answer ended in
 * an error.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function firstTry( output, context ) {
	const { turns } = getResult( context );
	const failures = turns.flatMap( ( turn ) => [
		...turn.failures,
		...( turn.error ? [ `error: ${ turn.error }` ] : [] ),
	] );
	return grade(
		! failures.length,
		failures.length
			? `Failed: ${ failures.join( '; ' ) }`
			: 'Every tool call worked the first time.'
	);
}

/**
 * The model said something in every turn.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function answered( output, context ) {
	const silent = getResult( context ).turns.filter(
		( turn ) => ! turn.text.trim()
	);
	return grade(
		! silent.length,
		silent.length
			? `No answer to: ${ silent.map( ( turn ) => turn.request ).join( '; ' ) }`
			: 'Every turn has an answer.'
	);
}

/**
 * The model edited the document in every turn.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function edited( output, context ) {
	const idle = getResult( context ).turns.filter(
		( turn ) => ! turn.applied
	);
	return grade(
		! idle.length,
		idle.length
			? `No edit for: ${ idle
					.map( ( turn ) => turn.request )
					.join( '; ' ) }`
			: 'Every turn edited the document.'
	);
}

/**
 * The model left the document as it was, for a question.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function unchanged( output, context ) {
	const result = getResult( context );
	const pass = result.document === context.vars.document;
	return grade(
		pass,
		pass ? 'The document is unchanged.' : 'The document was changed.'
	);
}

/**
 * The model read the document with its read tools.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function read( output, context ) {
	const pass = getResult( context ).turns.some( ( turn ) =>
		turn.requests.some( ( steps ) => steps.includes( 'read' ) )
	);
	return grade(
		pass,
		pass ? 'The model read the document.' : 'The model did not read it.'
	);
}

/**
 * The document afterwards has what the case asks for: `text` it must
 * have, `absent` text it must no longer have, `order` text that must
 * appear in that order, and `count` how many times it must have each
 * text.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function expected( output, context ) {
	const { document } = getResult( context );
	const {
		text = [],
		absent = [],
		order = [],
		count = {},
	} = context.config ?? {};
	const problems = [
		...text
			.filter( ( item ) => ! document.includes( item ) )
			.map( ( item ) => `missing "${ item }"` ),
		...absent
			.filter( ( item ) => document.includes( item ) )
			.map( ( item ) => `still has "${ item }"` ),
		...Object.entries( count )
			.filter(
				( [ item, times ] ) =>
					document.split( item ).length - 1 !== times
			)
			.map(
				( [ item, times ] ) =>
					`has "${ item }" ${
						document.split( item ).length - 1
					} times, not ${ times }`
			),
	];
	let from = 0;
	for ( const item of order ) {
		const index = document.indexOf( item, from );
		if ( index === -1 ) {
			problems.push( `"${ item }" is not in order` );
			break;
		}
		from = index + item.length;
	}
	return grade(
		! problems.length,
		problems.length
			? problems.join( '; ' )
			: 'The document has what the case asks for.'
	);
}

/**
 * Records the case's usage as metrics. It never fails a case.
 *
 * @param {string} output  The output.
 * @param {Object} context The context.
 */
export function usage( output, context ) {
	const { inputTokens, cachedInputTokens, outputTokens, requests, retries } =
		getResult( context ).usage;
	return {
		pass: true,
		score: 0,
		reason: `${ requests } requests: ${ inputTokens } input, ${ cachedInputTokens } cached input, ${ outputTokens } output tokens.`,
		namedScores: {
			inputTokens,
			cachedInputTokens,
			outputTokens,
			requests,
			retries,
		},
	};
}
