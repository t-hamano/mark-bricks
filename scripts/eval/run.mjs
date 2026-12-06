#!/usr/bin/env node

/**
 * Runs one evaluation case for `provider.mjs`, which sends it the
 * provider's `config` and the case's variables as JSON on the standard
 * input. The result is printed as JSON.
 *
 * Vite loads the TypeScript sources of the assistant, as in the tests.
 *
 * Usage: pnpm eval
 */

/**
 * External dependencies
 */
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const ROOT = path.resolve( import.meta.dirname, '../..' );

/* eslint-disable no-console -- A command line script reports through the console. */
// promptfoo reads the result from the standard output, so everything else
// goes to the standard error.
console.log =
	console.info =
	console.debug =
		( ...args ) => console.error( ...args );

// The case comes on the standard input, since a long document does not fit
// in the arguments on Windows.
const input = process.stdin.isTTY
	? '{}'
	: await new Response( process.stdin ).text();
const { config = {}, vars = {} } = JSON.parse( input || '{}' );

// The document can be empty, as for a new file.
if ( ! vars.request || typeof vars.document !== 'string' ) {
	console.error(
		'Run the evaluation with `pnpm eval`. This script runs one of its cases.'
	);
	process.exit( 1 );
}

const envFile = path.join( ROOT, '.env' );
if ( ! process.env.MARKBRICKS_EVAL_API_KEY && fs.existsSync( envFile ) ) {
	process.loadEnvFile( envFile );
}
const apiKey = process.env.MARKBRICKS_EVAL_API_KEY;
if ( ! apiKey ) {
	console.error(
		'Set MARKBRICKS_EVAL_API_KEY in .env at the root of the repository, or in the environment.'
	);
	process.exit( 1 );
}

const server = await createServer( {
	root: ROOT,
	configFile: false,
	logLevel: 'error',
	appType: 'custom',
	server: { middlewareMode: true, hmr: false, ws: false },
	optimizeDeps: { noDiscovery: true, include: [] },
} );

let code = 1;
try {
	const { runCase } = await server.ssrLoadModule( '/scripts/eval/runner.ts' );
	const result = await runCase(
		{
			request: vars.request,
			followUp: vars.followUp,
			document: vars.document,
			select: vars.select,
		},
		{ apiKey, model: config.model }
	);
	if ( result.requestErrors.length ) {
		// The request failed before the model answered, so the case is an
		// error, not a failure.
		console.error(
			`Anthropic answered with an error: ${ result.requestErrors.join(
				'\n'
			) }`
		);
	} else {
		process.stdout.write( JSON.stringify( result ) );
		code = 0;
	}
} catch ( error ) {
	console.error( error instanceof Error ? error.stack : error );
} finally {
	await server.close();
}
process.exit( code );
