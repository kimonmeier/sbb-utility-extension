<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { fade } from 'svelte/transition';
	import { DURATION_BASE } from '$lib/utils/motion';
	import type { BackendStatus } from '$lib/stores/backend';
	import { Button } from '$lib/components/ui';

	interface Props {
		status: BackendStatus;
		onretry?: () => void;
	}

	let { status, onretry }: Props = $props();

	const message = $derived(
		status.phase === 'connecting'
			? m.loading_connecting()
			: status.phase === 'initializing'
				? m.loading_initializing_db()
				: m.loading_preparing()
	);
</script>

<div
	class="gap-4 p-6 flex h-full flex-col items-center justify-center text-center"
	role="status"
	aria-live="polite"
	out:fade={{ duration: DURATION_BASE }}
>
	{#if status.phase === 'error'}
		<h1 class="text-xl font-semibold">{m.loading_error_title()}</h1>
		<p class="text-base-content/70 max-w-sm text-sm">{m.loading_error_hint()}</p>
		<p class="text-error max-w-sm text-xs break-words">{status.error}</p>
		<Button variant="primary" onclick={onretry}>{m.loading_retry()}</Button>
	{:else}
		<span class="loading loading-spinner loading-lg text-primary"></span>
		<p class="text-base-content/70 text-sm">{message}</p>
	{/if}
</div>
