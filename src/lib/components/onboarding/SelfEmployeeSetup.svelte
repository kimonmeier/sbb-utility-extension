<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { Button, Input, Select } from '$lib/components/ui';
	import { sendWorkerDataMessage } from '$background/messages/messageSender';
	import { alertQueue } from '$lib/stores/alert';
	import { appMode, setEinzelnutzerMode } from '$lib/stores/appMode';
	import { SopreDepot } from '$background/api/types/sopretypes';
	import { getDepotLabel, normalisiereMitarbeiterId } from '$lib/utils/employee';

	interface Props {
		oncomplete?: () => void;
	}

	let { oncomplete }: Props = $props();

	const NEU = '__neu__';
	// Fuer sich selbst gibt es kein "unbekanntes" Depot.
	const DEPOTS = [SopreDepot.OLTEN, SopreDepot.BASEL, SopreDepot.AARAU];

	let employees: { id: string; name: string; employeeIdentification: string }[] = $state([]);
	let auswahl: string = $state(NEU);
	let name: string = $state('');
	let employeeIdentification: string = $state('');
	let depot: SopreDepot | null = $state(null);
	let isSaving = $state(false);

	async function fetchEmployees() {
		const result = await sendWorkerDataMessage('QUERY_DB', 'GET_EPMLOYEES');

		if (result.success) {
			employees = result.employees || [];
			// Bestehende Installationen: die frueher gewaehlte Person oder, wenn es
			// nur eine gibt, diese vorauswaehlen.
			const bekannt = employees.find((entry) => entry.id === $appMode.selfEmployeeId);
			if (bekannt) {
				auswahl = bekannt.id;
			} else if (employees.length === 1) {
				auswahl = employees[0].id;
			}
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.employee_error_fetch({ error: result.error ?? '' })
			});
		}
	}

	async function speichern() {
		let result;

		if (auswahl !== NEU) {
			isSaving = true;
			result = await setEinzelnutzerMode({ selfEmployeeId: auswahl });
		} else {
			if (!name.trim() || !employeeIdentification) {
				alertQueue.queue({ type: 'error', message: m.employee_error_missing_fields() });
				return;
			}

			const normalisiert = normalisiereMitarbeiterId(employeeIdentification);
			if (!normalisiert) {
				alertQueue.queue({ type: 'error', message: m.employee_error_invalid_id() });
				return;
			}

			if (!depot) {
				alertQueue.queue({ type: 'error', message: m.self_setup_error_depot() });
				return;
			}

			isSaving = true;
			result = await setEinzelnutzerMode({
				neuerMitarbeiter: { name: name.trim(), employeeIdentification: normalisiert, depot }
			});
		}

		isSaving = false;

		if (result.success) {
			oncomplete?.();
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.mode_error_save({ error: result.error ?? '' })
			});
		}
	}

	$effect(() => {
		fetchEmployees();
	});
</script>

<div class="gap-4 flex flex-col">
	{#if employees.length > 0}
		<div>
			<p class="mb-2 text-sm opacity-70">{m.self_setup_choose_existing()}</p>
			<div class="gap-2 flex flex-col">
				{#each employees as entry (entry.id)}
					<label class="label gap-3 cursor-pointer">
						<input type="radio" class="radio radio-primary" value={entry.id} bind:group={auswahl} />
						<span>{entry.name} ({entry.employeeIdentification})</span>
					</label>
				{/each}
				<label class="label gap-3 cursor-pointer">
					<input type="radio" class="radio radio-primary" value={NEU} bind:group={auswahl} />
					<span>{m.self_setup_new()}</span>
				</label>
			</div>
		</div>
	{/if}

	{#if auswahl === NEU}
		<fieldset class="fieldset">
			<label for="self-name" class="label">{m.employee_form_name_label()}</label>
			<Input id="self-name" type="text" class="input input-bordered w-full" bind:value={name} />
			<label for="self-employeeIdentification" class="label">{m.self_setup_id_label()}</label>
			<Input
				id="self-employeeIdentification"
				type="text"
				class="input input-bordered w-full"
				placeholder="U123456"
				bind:value={employeeIdentification}
			/>
			<label for="self-depot" class="label">{m.employee_form_depot_label()}</label>
			<Select
				id="self-depot"
				className="w-full"
				onchange={(event) => (depot = event.detail)}
				items={DEPOTS.map((entry) => ({ label: getDepotLabel(entry), value: entry }))}
				placeholder={m.employee_form_depot_placeholder()}
			/>
		</fieldset>
	{/if}

	<Button
		variant="primary"
		class="w-full"
		onclick={speichern}
		loading={isSaving}
		disabled={isSaving}>{m.self_setup_submit()}</Button
	>
</div>
