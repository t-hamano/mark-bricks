/// <reference path="../wp-block-library.d.ts" />

/**
 * WordPress dependencies
 */
import {
	createBlock,
	getDefaultBlockName,
	type BlockConfiguration,
	type BlockInputTransform,
} from '@wordpress/blocks';
import * as separator from '@wordpress/block-library/build-module/separator/index.mjs';

/**
 * Internal dependencies
 */
import type { SeparatorMarker } from './types';

const { name } = separator;

const INPUT_PATTERNS: { regExp: RegExp; marker: SeparatorMarker }[] = [
	{ regExp: /^\*{3,}$/, marker: '*' },
	{ regExp: /^_{3,}$/, marker: '_' },
];

/**
 * Core handles `---`; this adds the other Markdown delimiters `***` and `___`.
 */
const transforms: BlockConfiguration[ 'transforms' ] = {
	...separator.settings.transforms,
	from: [
		...( separator.settings.transforms?.from ?? [] ),
		...INPUT_PATTERNS.map< BlockInputTransform >(
			( { regExp, marker } ) => ( {
				type: 'input',
				regExp,
				transform: () => [
					createBlock( name, {
						markdownData: {
							format: { marker, repetition: 3, spaces: false },
						},
					} ),
					createBlock( getDefaultBlockName() as string ),
				],
			} )
		),
	],
};

export default transforms;
