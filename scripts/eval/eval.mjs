#!/usr/bin/env node

/**
 * Runs the evaluation with promptfoo and adds the run to `history.jsonl`.
 * promptfoo writes the results to a temporary file, which is removed
 * after they are read.
 *
 * The run is recorded only when every case passed. Otherwise, and when
 * promptfoo wrote no results, such as when it was stopped, the command
 * ends with an error.
 *
 * Usage: pnpm eval [promptfoo's options]
 */

/**
 * External dependencies
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Internal dependencies
 */
import { record } from './record.mjs';

/**
 * The version of promptfoo, fixed so that runs can be compared.
 */
export const PROMPTFOO = 'promptfoo@0.125.1';

const ROOT = path.resolve( import.meta.dirname, '../..' );

/* eslint-disable no-console -- A command line script reports through the console. */
// pnpm runs this script, and runs promptfoo with `pnpm dlx`, without a shell.
// Since pnpm 12, `npm_execpath` is pnpm's native executable, not a script
// for Node.js, so it is run directly.
const pnpm = process.env.npm_execpath;
if ( ! pnpm ) {
	console.error( 'Run the evaluation with `pnpm eval`.' );
	process.exit( 1 );
}

const folder = fs.mkdtempSync( path.join( os.tmpdir(), 'mark-bricks-eval-' ) );
const RESULTS = path.join( folder, 'results.json' );
process.on( 'exit', () =>
	fs.rmSync( folder, { recursive: true, force: true } )
);

const { status, error } = spawnSync(
	pnpm,
	[
		'dlx',
		PROMPTFOO,
		'eval',
		'-c',
		'scripts/eval/promptfooconfig.yaml',
		'-o',
		RESULTS,
		...process.argv.slice( 2 ),
	],
	{ cwd: ROOT, stdio: 'inherit' }
);
if ( error ) {
	throw error;
}

console.log();
if ( ! fs.existsSync( RESULTS ) ) {
	console.error( 'promptfoo wrote no results, so the run is not recorded.' );
	process.exit( status || 1 );
}
try {
	record( RESULTS );
} catch ( recordError ) {
	console.error( recordError.message );
	process.exit( 1 );
}
process.exit( status ?? 1 );
