<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { getLocale } from '@/paraglide/runtime.js';
	import { Button, Input } from '$lib/components/ui';
	import { sendWorkerDataMessage } from '$background/messages/messageSender';
	import { alertQueue } from '$lib/stores/alert';
	import { selectedYear } from '$lib/stores/selectedYear';
	import { formatSaldo, formatStunden, parseStunden } from '$lib/utils/stunden';

	const props: {
		employeeId: string;
	} = $props();

	let jahr: string = $state(String($selectedYear));
	let soll: string[] = $state(Array(12).fill(''));
	let uebertrag: string = $state('');
	let vorschlag: number | null = $state(null);

	const monatsNamen = $derived(
		Array.from({ length: 12 }, (_, index) =>
			new Intl.DateTimeFormat(getLocale(), { month: 'long' }).format(new Date(2026, index, 1))
		)
	);

	async function fetchEingaben(fuerJahr: number) {
		const result = await sendWorkerDataMessage('QUERY_DB', 'GET_EMPLOYEE_GLZ_EINGABEN', {
			employeeId: props.employeeId,
			jahr: fuerJahr
		});

		// Wurde inzwischen ein anderes Jahr eingetippt, ist diese Antwort veraltet.
		if (fuerJahr !== parseInt(jahr, 10)) {
			return;
		}

		if (result.success && result.eingaben) {
			soll = result.eingaben.sollProMonat.map((minuten) =>
				minuten === null ? '' : formatStunden(minuten)
			);
			uebertrag =
				result.eingaben.uebertragMinuten === null
					? ''
					: formatStunden(result.eingaben.uebertragMinuten);
			vorschlag = result.vorschlagUebertragMinuten ?? null;
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.employee_glz_error_fetch({ error: result.error ?? '' })
			});
		}
	}

	async function saveEingaben() {
		const parsedJahr = parseInt(jahr, 10);
		const sollProMonat = soll.map(parseStunden);
		const uebertragMinuten = parseStunden(uebertrag);

		if (
			Number.isNaN(parsedJahr) ||
			sollProMonat.some((wert) => Number.isNaN(wert)) ||
			Number.isNaN(uebertragMinuten)
		) {
			alertQueue.queue({ type: 'error', message: m.employee_glz_error_invalid() });
			return;
		}

		const result = await sendWorkerDataMessage('INSERT_DB', 'UPSERT_EMPLOYEE_GLZ_EINGABEN', {
			employeeId: props.employeeId,
			jahr: parsedJahr,
			sollProMonat,
			uebertragMinuten
		});

		if (result.success) {
			alertQueue.queue({ type: 'success', message: m.employee_glz_saved() });
			await fetchEingaben(parsedJahr);
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.employee_glz_error_save({ error: result.error ?? '' })
			});
		}
	}

	$effect(() => {
		const fuerJahr = parseInt(jahr, 10);
		if (!Number.isNaN(fuerJahr)) {
			fetchEingaben(fuerJahr);
		}
	});
</script>

<div class="bg-base-100 rounded-3xl p-4">
	<h3 class="text-xl w-full text-center">{m.employee_glz_legend()}</h3>
	<p class="text-sm text-neutral mt-2">{m.employee_glz_hint()}</p>

	<fieldset class="fieldset">
		<label for="glz-jahr" class="label">{m.employee_glz_year_label()}</label>
		<Input id="glz-jahr" type="number" class="w-full" bind:value={jahr} />

		<label for="glz-uebertrag" class="label">{m.employee_glz_uebertrag_label()}</label>
		<div class="gap-2 flex">
			<Input id="glz-uebertrag" class="w-full" placeholder="0.00" bind:value={uebertrag} />
			{#if vorschlag !== null}
				<Button
					class="shrink-0"
					onclick={() => {
						uebertrag = formatStunden(vorschlag!);
					}}
				>
					{m.employee_glz_vorschlag({ stunden: formatSaldo(vorschlag) })}
				</Button>
			{/if}
		</div>

		<p class="label mt-2">{m.employee_glz_soll_label()}</p>
		<div class="gap-2 sm:grid-cols-3 grid grid-cols-2">
			{#each monatsNamen as name, index (index)}
				<label class="text-sm flex flex-col">
					<span class="opacity-70">{name}</span>
					<Input size="sm" class="w-full" placeholder="–" bind:value={soll[index]} />
				</label>
			{/each}
		</div>

		<Button class="mt-4 w-full" onclick={saveEingaben}>{m.employee_glz_submit()}</Button>
	</fieldset>
</div>
