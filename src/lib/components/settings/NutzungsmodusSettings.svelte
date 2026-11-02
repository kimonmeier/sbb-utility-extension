<script lang="ts">
	import { m } from '@/paraglide/messages';
	import Icon from '$lib/components/Icon.svelte';
	import { Button, Modal } from '$lib/components/ui';
	import SelfEmployeeSetup from '$lib/components/onboarding/SelfEmployeeSetup.svelte';
	import { alertQueue } from '$lib/stores/alert';
	import { appMode, setCtfMode } from '$lib/stores/appMode';
	import { PersonStanding } from '$lib/icons';

	let setupOpen = $state(false);
	let isSaving = $state(false);

	const modeLabel = $derived(
		$appMode.mode === 'EINZELNUTZER' ? m.mode_einzelnutzer_title() : m.mode_ctf_title()
	);

	async function wechsleZuCtf() {
		isSaving = true;
		const result = await setCtfMode();
		isSaving = false;

		if (result.success) {
			alertQueue.queue({
				type: 'success',
				message: m.settings_mode_switched({ mode: m.mode_ctf_title() })
			});
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.mode_error_save({ error: result.error ?? '' })
			});
		}
	}

	function einzelnutzerEingerichtet() {
		setupOpen = false;
		alertQueue.queue({
			type: 'success',
			message: m.settings_mode_switched({ mode: m.mode_einzelnutzer_title() })
		});
	}
</script>

<div
	class="card bg-base-200 border-base-300 duration-sbb ease-sbb hover:shadow-sbb-1 shadow-sm border transition-shadow"
>
	<div class="card-body">
		<h2 class="card-title">
			<Icon icon={PersonStanding} size={24} />
			{m.settings_mode_title()}
		</h2>
		<p>{m.settings_mode_current({ mode: modeLabel })}</p>
		<p class="text-sm opacity-70">
			{$appMode.mode === 'EINZELNUTZER'
				? m.mode_einzelnutzer_description()
				: m.mode_ctf_description()}
		</p>

		{#if $appMode.mode === 'EINZELNUTZER'}
			<Button
				class="mt-2"
				variant="primary"
				onclick={wechsleZuCtf}
				loading={isSaving}
				disabled={isSaving}
			>
				{m.settings_mode_switch_ctf()}
			</Button>
		{:else}
			<p class="text-sm opacity-70">{m.settings_mode_einzelnutzer_hint()}</p>
			<Button class="mt-2" variant="primary" onclick={() => (setupOpen = true)}>
				{m.settings_mode_switch_einzelnutzer()}
			</Button>
		{/if}
	</div>
</div>

<Modal bind:open={setupOpen} title={m.self_setup_title()}>
	<p class="mb-4 text-sm opacity-70">{m.self_setup_subtitle()}</p>
	<SelfEmployeeSetup oncomplete={einzelnutzerEingerichtet} />
</Modal>
