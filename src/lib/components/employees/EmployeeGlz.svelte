<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { getLocale } from '@/paraglide/runtime.js';
	import { Button, Input } from '$lib/components/ui';
	import { sendWorkerDataMessage } from '$background/messages/messageSender';
	import { alertQueue } from '$lib/stores/alert';
	import { selectedYear } from '$lib/stores/selectedYear';
	import { formatSaldo, formatStunden, parseStunden } from '$lib/utils/stunden';
	import { lesePdfZeilen } from '$lib/utils/pdf-zeilen';
	import { parseZeitnachweis } from '$background/caluclations/glz/zeitnachweis';
	import type { ImportierterMonat } from '$background/caluclations/glz/store';
	import { Trash } from '$lib/icons';

	const props: {
		employeeId: string;
	} = $props();

	let jahr: string = $state(String($selectedYear));
	let soll: string[] = $state(Array(12).fill(''));
	let uebertrag: string = $state('');
	let vorschlag: number | null = $state(null);
	let importierteMonate: ImportierterMonat[] = $state([]);
	let importLaeuft = $state(false);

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
			importierteMonate = result.importierteMonate ?? [];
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

	function monatsLabel(jahrMonat: { jahr: number; monat: number }): string {
		return `${monatsNamen[jahrMonat.monat - 1]} ${jahrMonat.jahr}`;
	}

	/** Prueft, ob der Name im Report zum Mitarbeiter passt (Reihenfolge egal). */
	function nameStimmt(reportName: string | null, mitarbeiterName: string): boolean {
		if (!reportName) {
			return true;
		}
		const teile = (name: string) => new Set(name.toLowerCase().split(/\s+/).filter(Boolean));
		const report = teile(reportName);
		return [...teile(mitarbeiterName)].every((teil) => report.has(teil));
	}

	async function importierePdf(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const dateien = [...(input.files ?? [])];
		input.value = '';
		if (dateien.length === 0) {
			return;
		}

		importLaeuft = true;
		try {
			const monate = [];
			for (const datei of dateien) {
				monate.push(...parseZeitnachweis(await lesePdfZeilen(datei)));
			}

			if (monate.length === 0 || monate.every((monat) => monat.tage.length === 0)) {
				alertQueue.queue({ type: 'error', message: m.employee_glz_import_leer() });
				return;
			}

			const mitarbeiter = await sendWorkerDataMessage('QUERY_DB', 'GET_EMPLOYEE_BY_ID', {
				employeeId: props.employeeId
			});
			const fremd = monate.find(
				(monat) => mitarbeiter.employee && !nameStimmt(monat.name, mitarbeiter.employee.name)
			);
			if (
				fremd &&
				!confirm(
					m.employee_glz_import_name_warnung({
						report: fremd.name ?? '',
						mitarbeiter: mitarbeiter.employee?.name ?? ''
					})
				)
			) {
				return;
			}

			const result = await sendWorkerDataMessage('INSERT_DB', 'IMPORT_SAP_ZEITNACHWEIS', {
				employeeId: props.employeeId,
				monate
			});

			if (result.success) {
				alertQueue.queue({
					type: 'success',
					message: m.employee_glz_import_ok({ monate: monate.map(monatsLabel).join(', ') })
				});
				await fetchEingaben(parseInt(jahr, 10));
			} else {
				alertQueue.queue({
					type: 'error',
					message: m.employee_glz_import_error({ error: result.error ?? '' })
				});
			}
		} catch (error) {
			console.error('Error reading SAP Zeitnachweis:', error);
			alertQueue.queue({
				type: 'error',
				message: m.employee_glz_import_error({ error: String(error) })
			});
		} finally {
			importLaeuft = false;
		}
	}

	async function loescheImport(monat: ImportierterMonat) {
		const result = await sendWorkerDataMessage('DELETE_DB', 'DELETE_SAP_ZEITNACHWEIS', {
			employeeId: props.employeeId,
			jahr: monat.jahr,
			monat: monat.monat
		});

		if (result.success) {
			await fetchEingaben(parseInt(jahr, 10));
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.employee_glz_import_error({ error: result.error ?? '' })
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

	<div class="border-base-300 mt-4 pt-4 border-t">
		<p class="font-medium">{m.employee_glz_import_title()}</p>
		<p class="text-sm text-neutral mt-1">{m.employee_glz_import_hint()}</p>
		<input
			type="file"
			accept="application/pdf"
			multiple
			class="file-input file-input-bordered mt-2 w-full"
			disabled={importLaeuft}
			onchange={importierePdf}
		/>
		{#if importLaeuft}
			<p class="text-sm mt-2 opacity-70">{m.employee_glz_import_laeuft()}</p>
		{/if}

		{#if importierteMonate.length > 0}
			<ul class="mt-3 gap-1 text-sm flex flex-col">
				{#each importierteMonate as monat (`${monat.jahr}-${monat.monat}`)}
					<li class="gap-2 flex items-center justify-between">
						<span>
							{m.employee_glz_import_eintrag({
								monat: monatsLabel(monat),
								tage: monat.tage,
								saldo:
									monat.saldoGesamtMinuten === null ? '–' : formatSaldo(monat.saldoGesamtMinuten)
							})}
						</span>
						<button
							class="btn btn-ghost btn-xs"
							aria-label={m.employee_glz_import_loeschen()}
							onclick={() => loescheImport(monat)}
						>
							<Trash size={14} />
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>
