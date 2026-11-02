<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { sendWorkerDataMessage } from '$background/messages/messageSender';
	import { alertQueue } from '$lib/stores/alert';
	import { selectedYear } from '$lib/stores/selectedYear';
	import { onMount } from 'svelte';

	let jahre: number[] = $state([$selectedYear]);

	onMount(async () => {
		const result = await sendWorkerDataMessage('QUERY_DB', 'GET_VERFUEGBARE_JAHRE');

		if (result.success) {
			const geladen = result.jahre ?? [];
			jahre = geladen.includes($selectedYear) ? geladen : [...geladen, $selectedYear];
			jahre.sort((a, b) => b - a);
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.calc_error_fetch({ error: result.error ?? '' })
			});
		}
	});
</script>

<label class="gap-2 text-sm flex items-center">
	<span class="opacity-70">{m.calc_year_label()}</span>
	<select
		class="select select-bordered select-sm"
		value={$selectedYear}
		onchange={(event) => selectedYear.set(Number(event.currentTarget.value))}
	>
		{#each jahre as jahr (jahr)}
			<option value={jahr}>{jahr}</option>
		{/each}
	</select>
</label>
