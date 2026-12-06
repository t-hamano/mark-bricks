import { defineConfig, devices } from '@playwright/test';

/**
 * Tests against the static Storybook build, built with `STORYBOOK_TESTS=1`.
 *
 * - `visual`: visual regression tests. Screenshots depend on the fonts and
 *   rendering of the OS, so the baselines are taken in the Playwright Docker
 *   image, both in CI and locally through `pnpm test:visual:docker`.
 * - `e2e`: end-to-end tests of editing in the editor. They take no
 *   screenshots, so they run on any OS.
 */
export default defineConfig( {
	snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
	forbidOnly: !! process.env.CI,
	reporter: 'list',
	use: {
		...devices[ 'Desktop Chrome' ],
		viewport: { width: 1280, height: 800 },
	},
	expect: {
		toHaveScreenshot: { maxDiffPixelRatio: 0.01 },
	},
	projects: [
		{ name: 'visual', testDir: './visual' },
		{
			name: 'e2e',
			testDir: './e2e',
			use: { permissions: [ 'clipboard-read', 'clipboard-write' ] },
		},
	],
} );
