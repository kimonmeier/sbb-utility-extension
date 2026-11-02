<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { fly } from 'svelte/transition';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import SelfEmployeeSetup from './SelfEmployeeSetup.svelte';
	import { alertQueue } from '$lib/stores/alert';
	import { appMode, setCtfMode } from '$lib/stores/appMode';
	import { navigateTo } from '$lib/stores/navigation';
	import { ChevronLeft, Home, PersonStanding, Grid3x3 } from '$lib/icons';
	import { DURATION_BASE } from '$lib/utils/motion';

	// Fehlt nur die eigene Person (z. B. nach einem Import), ist der Modus schon klar.
	let step: 'mode' | 'self' = $state($appMode.mode === 'EINZELNUTZER' ? 'self' : 'mode');
	let isSaving = $state(false);

	async function waehleCtf() {
		isSaving = true;
		const result = await setCtfMode();
		isSaving = false;

		if (result.success) {
			navigateTo('home');
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.mode_error_save({ error: result.error ?? '' })
			});
		}
	}
</script>

<div class="space-y-6">
	<PageHeader icon={Home} title={m.onboarding_title()} subtitle={m.onboarding_subtitle()} />

	{#if step === 'mode'}
		<div class="gap-4 flex flex-col" in:fly={{ x: -24, duration: DURATION_BASE }}>
			<button
				class="card bg-base-100 border-base-300 hover:border-primary duration-sbb ease-sbb border-2 text-left transition-colors"
				disabled={isSaving}
				onclick={() => (step = 'self')}
			>
				<div class="card-body">
					<h2 class="card-title">
						<Icon icon={PersonStanding} size={24} />
						{m.mode_einzelnutzer_title()}
					</h2>
					<p class="text-sm opacity-70">{m.mode_einzelnutzer_description()}</p>
				</div>
			</button>
			<button
				class="card bg-base-100 border-base-300 hover:border-primary duration-sbb ease-sbb border-2 text-left transition-colors"
				disabled={isSaving}
				onclick={waehleCtf}
			>
				<div class="card-body">
					<h2 class="card-title">
						<Icon icon={Grid3x3} size={24} />
						{m.mode_ctf_title()}
					</h2>
					<p class="text-sm opacity-70">{m.mode_ctf_description()}</p>
				</div>
			</button>
		</div>
	{:else}
		<div in:fly={{ x: 24, duration: DURATION_BASE }}>
			{#if $appMode.mode !== 'EINZELNUTZER'}
				<button
					class="gap-1 duration-sbb ease-sbb text-neutral hover:text-primary mb-3 text-sm font-medium flex items-center transition-colors"
					onclick={() => (step = 'mode')}
				>
					<ChevronLeft size={18} />
					{m.onboarding_back()}
				</button>
			{/if}
			<div class="bg-base-100 rounded-3xl p-5">
				<h2 class="text-xl mb-1 font-bold">{m.self_setup_title()}</h2>
				<p class="mb-4 text-sm opacity-70">{m.self_setup_subtitle()}</p>
				<SelfEmployeeSetup oncomplete={() => navigateTo('home')} />
			</div>
		</div>
	{/if}
</div>
