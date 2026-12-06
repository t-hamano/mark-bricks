/**
 * External dependencies
 */
import { openUrl } from '@tauri-apps/plugin-opener';
import { useState } from 'react';

/**
 * WordPress dependencies
 */
import { createInterpolateElement } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import {
	Badge,
	Button,
	Card,
	CollapsibleCard,
	InputControl,
	Link,
	Notice,
	SelectControl,
	Stack,
	Text,
} from '@wordpress/ui';

/**
 * Internal dependencies
 */
import type { AiModel } from '../../ai/provider';
import { isListedModel, PROVIDERS, type AiProvider } from '../../ai/providers';
import { checkApiKey, deleteApiKey, saveApiKey } from '../../ai/settings';

type Props = {
	provider: AiProvider;
	/**
	 * Whether an API key is saved for the provider, or `null` while it is
	 * not known yet.
	 */
	hasKey: boolean | null;
	/**
	 * The chosen model's id, or an empty string for the default model.
	 */
	model: string;
	onKeyChange: ( hasKey: boolean ) => void;
	onModelChange: ( model: string ) => void;
};

type KeyStatus =
	| { kind: 'idle' }
	| { kind: 'busy' }
	| { kind: 'saved' }
	| { kind: 'deleted' }
	| { kind: 'error'; message: string };

type ModelItem = { value: string; label: string };

/**
 * The value shown, masked, in place of a saved API key.
 */
const SAVED_KEY_MASK = '•'.repeat( 24 );

/**
 * The item value of the default model. The select shows its placeholder for
 * an empty value, so the setting's empty string is not used as is.
 */
export const DEFAULT_MODEL_ITEM = 'default';

/**
 * The items of the model list: the default model first, then the
 * provider's models.
 *
 * @param models       The provider's models.
 * @param defaultModel The id of the provider's default model.
 */
export function getModelItems( models: AiModel[], defaultModel: string ) {
	const items: ModelItem[] = [
		{
			value: DEFAULT_MODEL_ITEM,
			label: sprintf(
				/* translators: %s: The id of the default AI model, such as claude-sonnet-5-5. */
				__( 'Default (%s)', 'mark-bricks' ),
				defaultModel
			),
		},
		...models.map( ( model ) => ( {
			value: model.id,
			label: model.id,
		} ) ),
	];
	return items;
}

// A card to connect a provider with its API key, and to choose its model.
export function AiProviderCard( {
	provider,
	hasKey,
	model,
	onKeyChange,
	onModelChange,
}: Props ) {
	const providerInfo = PROVIDERS[ provider ];
	const [ key, setKey ] = useState( '' );
	const [ keyStatus, setKeyStatus ] = useState< KeyStatus >( {
		kind: 'idle',
	} );

	const onSave = async () => {
		setKeyStatus( { kind: 'busy' } );
		try {
			await checkApiKey( provider, key );
		} catch ( error ) {
			setKeyStatus( {
				kind: 'error',
				message: ( error as Error ).message,
			} );
			return;
		}
		try {
			await saveApiKey( provider, key );
			setKey( '' );
			setKeyStatus( { kind: 'saved' } );
			onKeyChange( true );
		} catch ( error ) {
			setKeyStatus( { kind: 'error', message: String( error ) } );
		}
	};

	const onDelete = async () => {
		setKeyStatus( { kind: 'busy' } );
		try {
			await deleteApiKey( provider );
			setKeyStatus( { kind: 'deleted' } );
			onKeyChange( false );
			// The model was chosen for that key.
			onModelChange( '' );
		} catch ( error ) {
			setKeyStatus( { kind: 'error', message: String( error ) } );
		}
	};

	const isBusy = keyStatus.kind === 'busy';
	const modelItems = getModelItems(
		providerInfo.models,
		providerInfo.defaultModel
	);
	// A model chosen before the list changed is no longer used, and the
	// assistant sends no message until another one is chosen.
	const isUnlisted = !! model && ! isListedModel( provider, model );
	const keyHost = new URL( providerInfo.keyUrl ).host;
	const usageHost = new URL( providerInfo.usageUrl ).host;

	return (
		<CollapsibleCard.Root className="preferences-modal__provider-card">
			<CollapsibleCard.Header>
				<Stack
					direction="row"
					gap="sm"
					justify="space-between"
					align="center"
				>
					<Card.Title>{ providerInfo.name }</Card.Title>
					{ hasKey && isUnlisted && (
						<Badge intent="high">
							{ __( 'No model selected', 'mark-bricks' ) }
						</Badge>
					) }
					{ hasKey && ! isUnlisted && (
						<Badge intent="stable">
							{ __( 'Connected', 'mark-bricks' ) }
						</Badge>
					) }
					{ hasKey === false && (
						<Badge intent="none">
							{ __( 'Not connected', 'mark-bricks' ) }
						</Badge>
					) }
				</Stack>
			</CollapsibleCard.Header>
			<CollapsibleCard.Content>
				<Stack direction="column" gap="lg">
					<form
						onSubmit={ ( event ) => {
							event.preventDefault();
							if ( isBusy ) {
								return;
							}
							if ( hasKey ) {
								onDelete();
							} else if ( key.trim() ) {
								onSave();
							}
						} }
					>
						<Stack direction="row" gap="sm" align="flex-end">
							<InputControl
								className="preferences-modal__api-key-input"
								size="compact"
								type="password"
								autoComplete="off"
								spellCheck={ false }
								label={ __( 'API key', 'mark-bricks' ) }
								placeholder={ providerInfo.keyPlaceholder }
								// The saved key never reaches the webview, so
								// a placeholder value stands for it.
								value={ hasKey ? SAVED_KEY_MASK : key }
								onValueChange={ setKey }
								disabled={ !! hasKey }
							/>
							<Button
								type="submit"
								variant="outline"
								size="compact"
								disabled={
									hasKey === null ||
									isBusy ||
									( ! hasKey && ! key.trim() )
								}
								loading={ isBusy }
								loadingAnnouncement={
									hasKey
										? __(
												'Deleting the API key…',
												'mark-bricks'
											)
										: __(
												'Checking the API key…',
												'mark-bricks'
											)
								}
							>
								{ hasKey
									? __( 'Delete', 'mark-bricks' )
									: __( 'Save', 'mark-bricks' ) }
							</Button>
						</Stack>
					</form>
					<Stack direction="column" gap="xs">
						<Text variant="body-sm" render={ <p /> }>
							{ createInterpolateElement(
								sprintf(
									/* translators: %s: The address of the site where API keys are created, such as platform.claude.com. */
									__(
										'Get your API key at <a>%s</a>',
										'mark-bricks'
									),
									keyHost
								),
								{
									a: (
										<Link
											href={ providerInfo.keyUrl }
											openInNewTab
											onClick={ ( event ) => {
												event.preventDefault();
												openUrl( providerInfo.keyUrl );
											} }
										/>
									),
								}
							) }
						</Text>
						<Text variant="body-sm" render={ <p /> }>
							{ createInterpolateElement(
								sprintf(
									/* translators: %s: The address of the site that shows the API's usage and billing, such as platform.claude.com. */
									__(
										'Check your usage and billing at <a>%s</a>',
										'mark-bricks'
									),
									usageHost
								),
								{
									a: (
										<Link
											href={ providerInfo.usageUrl }
											openInNewTab
											onClick={ ( event ) => {
												event.preventDefault();
												openUrl(
													providerInfo.usageUrl
												);
											} }
										/>
									),
								}
							) }
						</Text>
					</Stack>
					{ keyStatus.kind === 'saved' && (
						<Notice.Root intent="success">
							<Notice.Description>
								{ __(
									'The API key was saved.',
									'mark-bricks'
								) }
							</Notice.Description>
						</Notice.Root>
					) }
					{ keyStatus.kind === 'deleted' && (
						<Notice.Root intent="success">
							<Notice.Description>
								{ __(
									'The API key was deleted.',
									'mark-bricks'
								) }
							</Notice.Description>
						</Notice.Root>
					) }
					{ keyStatus.kind === 'error' && (
						<Notice.Root intent="error">
							<Notice.Description>
								{ keyStatus.message }
							</Notice.Description>
						</Notice.Root>
					) }
					{ hasKey && (
						<SelectControl
							size="compact"
							label={ __( 'Model', 'mark-bricks' ) }
							items={ modelItems }
							value={
								modelItems.find(
									( item ) =>
										item.value ===
										( model || DEFAULT_MODEL_ITEM )
								) ?? null
							}
							isItemEqualToValue={ ( a, b ) =>
								a.value === b.value
							}
							onValueChange={ ( item ) => {
								if ( item ) {
									onModelChange(
										item.value === DEFAULT_MODEL_ITEM
											? ''
											: ( item.value ?? '' )
									);
								}
							} }
						/>
					) }
					{ hasKey && isUnlisted && (
						<Notice.Root intent="error">
							<Notice.Description>
								{ sprintf(
									/* translators: %s: The id of the AI model that was chosen, such as claude-opus-4-8. */
									__(
										'The model %s is no longer available, so no model is selected. Choose a model to use the AI Assistant.',
										'mark-bricks'
									),
									model
								) }
							</Notice.Description>
						</Notice.Root>
					) }
				</Stack>
			</CollapsibleCard.Content>
		</CollapsibleCard.Root>
	);
}
