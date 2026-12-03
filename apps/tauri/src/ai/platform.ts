/**
 * External dependencies
 */
import type { AiPlatform } from '@mark-bricks/editor/ai';

/**
 * WordPress dependencies
 */
import { dispatch, select } from '@wordpress/data';
import { __, sprintf } from '@wordpress/i18n';
import { store as preferencesStore } from '@wordpress/preferences';

/**
 * Internal dependencies
 */
import { createChat } from './chat';
import { AiError } from './error';
import { withCustomInstructions } from './instructions';
import {
	getListedModelOf,
	getModelOf,
	isListedModel,
	PROVIDERS,
	toProvider,
	type AiProvider,
} from './providers';
import { hasApiKey } from './settings';
import { createTauriTransport } from './transport';
import { openPreferences } from '../components/preferences-modal/open';

/**
 * The provider chosen in the preferences, or the default provider.
 */
export function getChosenProvider(): AiProvider {
	return toProvider(
		select( preferencesStore ).get( 'mark-bricks', 'aiProvider' )
	);
}

/**
 * The model chosen in the preferences, or the chosen provider's default
 * model when none is chosen, or the chosen one is no longer listed.
 */
export function getChosenModel(): string {
	const provider = getChosenProvider();
	const model = getListedModelOf(
		select( preferencesStore ).get( 'mark-bricks', 'aiModels' ),
		provider
	);
	return model || PROVIDERS[ provider ].defaultModel;
}

/**
 * The Tauri implementation of `Platform.ai`: the chosen provider's API,
 * through the `ai_request` command, with the API key and the model from the
 * settings.
 */
/**
 * Forgets the model chosen for the provider when the provider no longer
 * lists it, such as after an update changed the list, and tells the user.
 * The next message uses the default model.
 *
 * @param provider The provider.
 */
function forgetUnlistedModel( provider: AiProvider ) {
	const models = select( preferencesStore ).get( 'mark-bricks', 'aiModels' );
	const model = getModelOf( models, provider );
	if ( ! model || isListedModel( provider, model ) ) {
		return;
	}
	const { [ provider ]: _, ...rest } = models as Record< string, unknown >;
	dispatch( preferencesStore ).set( 'mark-bricks', 'aiModels', rest );
	throw new AiError(
		sprintf(
			/* translators: %s: The id of the AI model that was chosen, such as claude-opus-4-8. */
			__(
				'The model %s is no longer available, so no model is selected. Send your message again to use the default model, or choose a model in the settings.',
				'mark-bricks'
			),
			model
		)
	);
}

export const aiPlatform: AiPlatform = {
	async hasApiKey() {
		const chosen = getChosenProvider();
		if ( await hasApiKey( chosen ) ) {
			return true;
		}
		// The chosen provider has no key, but another one may: one whose key
		// was saved after the settings were closed, before the panel could
		// choose it. The assistant then uses that one.
		for ( const provider of Object.keys( PROVIDERS ) as AiProvider[] ) {
			if ( provider !== chosen && ( await hasApiKey( provider ) ) ) {
				dispatch( preferencesStore ).set(
					'mark-bricks',
					'aiProvider',
					provider
				);
				return true;
			}
		}
		return false;
	},
	async chat( request ) {
		// The provider, the model, and the custom instructions are read for each message, so that the
		// ones changed during the conversation are used for the next message.
		const provider = getChosenProvider();
		forgetUnlistedModel( provider );
		const chat = createChat( {
			provider: PROVIDERS[ provider ],
			transport: createTauriTransport( provider ),
			model: getChosenModel(),
		} );
		return chat( {
			...request,
			system: withCustomInstructions(
				request.system,
				select( preferencesStore ).get(
					'mark-bricks',
					'aiInstructions'
				)
			),
		} );
	},
	openSettings() {
		openPreferences( 'ai' );
	},
};
