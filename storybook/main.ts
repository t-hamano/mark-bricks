import type { StorybookConfig } from '@storybook/react-vite';
import { dedupe } from '@mark-bricks/editor/vite-dedupe';

const config: StorybookConfig = {
	// Relative image URLs in the shared Markdown examples resolve against
	// the Storybook root, both in development and under /storybook/ on Pages.
	staticDirs: [ '../packages/fixtures/markdown' ],
	stories: [
		'./*.stories.@(ts|tsx)',
		// The page that the editor's stories show their slides in, in a frame.
		'./slide-preview/*.stories.@(ts|tsx)',
		// The stories of the visual regression and end-to-end tests stay out
		// of the published Storybook.
		...( process.env.STORYBOOK_TESTS
			? [ './visual/*.stories.@(ts|tsx)', './e2e/*.stories.@(ts|tsx)' ]
			: [] ),
	],
	framework: {
		name: '@storybook/react-vite',
		options: {},
	},
	typescript: {
		reactDocgen: 'react-docgen-typescript',
	},
	addons: [ '@storybook/addon-docs', '@storybook/addon-themes' ],
	viteFinal: ( viteConfig ) => ( {
		...viteConfig,
		resolve: {
			...viteConfig.resolve,
			// Like the apps, so that one copy of each store package loads.
			dedupe: [ ...( viteConfig.resolve?.dedupe ?? [] ), ...dedupe ],
		},
		build: {
			...viteConfig.build,
			// Preserve light-dark(): color-scheme is injected at runtime, so
			// Lightning CSS cannot generate its compatibility variables.
			cssTarget: [ 'chrome123', 'edge123', 'firefox120', 'safari17.5' ],
		},
	} ),
};

export default config;
