<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { sendWorkerDataMessage } from '$background/messages/messageSender';
	import { SopreTourType } from '$background/api/types/sopretypes';
	import type { FehlenderTag, ManuellerTag } from '$background/db/manuelleTage';
	import type { PlanVorschlag } from '$background/caluclations/linie/store';
	import { alertQueue } from '$lib/stores/alert';
	import { locale } from '$lib/stores/locale';
	import { Button } from '$lib/components/ui';
	import Icon from '$lib/components/Icon.svelte';
	import { Trash, TriangleAlert } from '$lib/icons';

	interface Props {
		employeeId: string;
		jahr: number;
		/** Nach jeder Aenderung, damit die Berechnung neu geladen wird. */
		onchange?: () => void;
	}

	let { employeeId, jahr, onchange }: Props = $props();

	type Typ = 'TOUR' | SopreTourType;

	const TYPEN: { value: Typ; label: () => string }[] = [
		{ value: 'TOUR', label: m.tag_typ_tour },
		{ value: SopreTourType.RESERVE, label: m.tag_typ_reserve },
		{ value: SopreTourType.RESERVE_FRÜH, label: m.tag_typ_reserve_frueh },
		{ value: SopreTourType.RESERVE_SPÄT, label: m.tag_typ_reserve_spaet },
		{ value: SopreTourType.RUHETAGE, label: m.tag_typ_ruhetag },
		{ value: SopreTourType.KOMPENSATIONSTAG, label: m.tag_typ_kompensationstag },
		{ value: SopreTourType.FERIEN, label: m.tag_typ_ferien },
		{ value: SopreTourType.FERIEN_EINZELTAG, label: m.tag_typ_ferien_einzeltag },
		{ value: SopreTourType.KRANK, label: m.tag_typ_krank },
		{ value: SopreTourType.NICHTBERUFSUNFALL, label: m.tag_typ_nbu },
		{ value: SopreTourType.BERUFSUNFALL, label: m.tag_typ_bu },
		{ value: SopreTourType.UNBEZAHLTER_URLAUB, label: m.tag_typ_uub },
		{ value: SopreTourType.WOHNUNGSWECHSEL, label: m.tag_typ_ww }
	];

	let fehlend: FehlenderTag[] = $state([]);
	let manuell: ManuellerTag[] = $state([]);
	let eingaben: Record<string, { typ: Typ | ''; nummer: string }> = $state({});
	let isSaving = $state(false);

	const mitVorschlag = $derived(fehlend.filter((tag) => vorschlagAlsTyp(tag.vorschlag) !== ''));

	function vorschlagAlsTyp(vorschlag: PlanVorschlag | null): Typ | '' {
		if (!vorschlag) return '';
		if (vorschlag.tourNumber !== null) return 'TOUR';
		if (!vorschlag.abkuerzung || vorschlag.abkuerzung === SopreTourType.UNBEKANNT) return '';
		return vorschlag.abkuerzung;
	}

	function formatDatum(dateKey: string): string {
		// Mittag statt Mitternacht, damit keine Zeitzone den Tag verschiebt.
		return new Date(`${dateKey}T12:00:00`).toLocaleDateString(
			$locale === 'it' ? 'it-CH' : 'de-CH',
			{ weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }
		);
	}

	function tagLabel(tag: { abkuerzung: SopreTourType | null; tourNumber: number | null }): string {
		if (tag.tourNumber !== null) {
			return m.touren_normal({ TourNumber: tag.tourNumber, TourSuffix: '' });
		}
		return TYPEN.find((typ) => typ.value === tag.abkuerzung)?.label() ?? m.touren_unbekannt();
	}

	async function laden(jahr: number) {
		const result = await sendWorkerDataMessage('QUERY_DB', 'GET_FEHLENDE_TAGE', {
			employeeId,
			jahr
		});

		if (!result.success) {
			alertQueue.queue({
				type: 'error',
				message: m.fehlende_tage_error_fetch({ error: result.error ?? '' })
			});
			return;
		}

		fehlend = result.fehlend ?? [];
		manuell = result.manuell ?? [];
		eingaben = Object.fromEntries(
			fehlend.map((tag) => [
				tag.dateKey,
				{
					typ: vorschlagAlsTyp(tag.vorschlag),
					nummer: tag.vorschlag?.tourNumber != null ? String(tag.vorschlag.tourNumber) : ''
				}
			])
		);
	}

	/** Prueft die Eingabe eines Tages; null bei ungueltiger Eingabe (Meldung schon gezeigt). */
	function payloadFuer(dateKey: string) {
		const eingabe = eingaben[dateKey];
		if (!eingabe?.typ) {
			alertQueue.queue({ type: 'error', message: m.fehlende_tage_error_typ() });
			return null;
		}

		if (eingabe.typ === 'TOUR') {
			const tourNumber = Number.parseInt(eingabe.nummer, 10);
			if (Number.isNaN(tourNumber) || tourNumber <= 0) {
				alertQueue.queue({ type: 'error', message: m.fehlende_tage_error_nummer() });
				return null;
			}
			return { employeeId, dateKey, abkuerzung: null, tourNumber };
		}

		return { employeeId, dateKey, abkuerzung: eingabe.typ, tourNumber: null };
	}

	async function speichern(dateKeys: string[]) {
		const payloads = dateKeys.map(payloadFuer);
		if (payloads.some((payload) => payload === null)) return;

		isSaving = true;
		for (const payload of payloads) {
			const result = await sendWorkerDataMessage('INSERT_DB', 'UPSERT_MANUELLER_TAG', payload!);
			if (!result.success) {
				alertQueue.queue({
					type: 'error',
					message: m.fehlende_tage_error_save({ error: result.error ?? '' })
				});
				break;
			}
		}
		isSaving = false;

		await laden(jahr);
		onchange?.();
	}

	async function loeschen(id: string) {
		const result = await sendWorkerDataMessage('DELETE_DB', 'DELETE_MANUELLER_TAG', { id });
		if (!result.success) {
			alertQueue.queue({
				type: 'error',
				message: m.fehlende_tage_error_delete({ error: result.error ?? '' })
			});
		}

		await laden(jahr);
		onchange?.();
	}

	$effect(() => {
		laden(jahr);
	});
</script>

{#if fehlend.length > 0 || manuell.length > 0}
	<div class="bg-base-100 rounded-3xl p-4">
		<h3 class="text-xl mb-2 w-full text-center">{m.fehlende_tage_title()}</h3>

		{#if fehlend.length > 0}
			<div class="alert alert-warning mb-4">
				<Icon icon={TriangleAlert} size={20} />
				<div>
					<p class="font-bold">{m.fehlende_tage_count({ count: fehlend.length })}</p>
					<p class="text-sm">{m.fehlende_tage_hint()}</p>
				</div>
			</div>

			{#if mitVorschlag.length > 0}
				<Button
					class="mb-4 w-full"
					variant="primary"
					outline
					loading={isSaving}
					disabled={isSaving}
					onclick={() => speichern(mitVorschlag.map((tag) => tag.dateKey))}
				>
					{m.fehlende_tage_alle_vorschlaege({ count: mitVorschlag.length })}
				</Button>
			{/if}

			<div class="gap-3 flex flex-col">
				{#each fehlend as tag (tag.dateKey)}
					{#if eingaben[tag.dateKey]}
						<div class="gap-2 border-base-300 pb-3 flex flex-wrap items-center border-b">
							<div class="w-36">
								<div class="font-medium">{formatDatum(tag.dateKey)}</div>
								{#if tag.vorschlag && vorschlagAlsTyp(tag.vorschlag) !== ''}
									<div class="text-xs opacity-70">
										{m.fehlende_tage_vorschlag({ label: tagLabel(tag.vorschlag) })}
									</div>
								{/if}
							</div>
							<select
								class="select select-bordered select-sm min-w-40 flex-1"
								aria-label={m.fehlende_tage_typ()}
								bind:value={eingaben[tag.dateKey].typ}
							>
								<option value="" disabled>{m.fehlende_tage_typ()}</option>
								{#each TYPEN as typ (typ.value)}
									<option value={typ.value}>{typ.label()}</option>
								{/each}
							</select>
							{#if eingaben[tag.dateKey].typ === 'TOUR'}
								<input
									type="number"
									min="1"
									class="input input-bordered input-sm w-24"
									placeholder={m.fehlende_tage_nummer()}
									aria-label={m.fehlende_tage_nummer()}
									bind:value={eingaben[tag.dateKey].nummer}
								/>
							{/if}
							<Button
								size="sm"
								variant="primary"
								disabled={isSaving}
								onclick={() => speichern([tag.dateKey])}
							>
								{m.fehlende_tage_speichern()}
							</Button>
						</div>
					{/if}
				{/each}
			</div>
		{/if}

		{#if manuell.length > 0}
			<details class="mt-4">
				<summary class="font-medium cursor-pointer">
					{m.fehlende_tage_manuell_title({ count: manuell.length })}
				</summary>
				<p class="mt-2 text-sm opacity-70">{m.fehlende_tage_manuell_hint()}</p>
				<ul class="mt-2 gap-1 flex flex-col">
					{#each manuell as tag (tag.id)}
						<li class="flex items-center justify-between">
							<span>{formatDatum(tag.dateKey)} · {tagLabel(tag)}</span>
							<button
								class="btn btn-ghost btn-sm"
								aria-label={m.fehlende_tage_loeschen()}
								onclick={() => loeschen(tag.id)}
							>
								<Icon icon={Trash} size={16} />
							</button>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</div>
{/if}
