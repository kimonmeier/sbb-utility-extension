<script lang="ts">
	import { m } from '@/paraglide/messages';
	import { sendWorkerDataMessage } from '$background/messages/messageSender';
	import { alertQueue } from '$lib/stores/alert';
	import { navigateTo } from '$lib/stores/navigation';
	import { selectedYear } from '$lib/stores/selectedYear';
	import { onMount } from 'svelte';
	import YearSelect from './YearSelect.svelte';
	import FehlendeTage from './FehlendeTage.svelte';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import { ChevronLeft, Calculator } from '$lib/icons';
	import type { AccountId } from '$background/caluclations/types';
	import type { CalculationLogEntry } from '$background/caluclations/rules/types';
	import type { GlzMonat } from '$background/caluclations/glz/glz';
	import { getLocale } from '@/paraglide/runtime.js';
	import { formatSaldo, formatStunden } from '$lib/utils/stunden';

	const props: {
		employeeId: string;
		showBack?: boolean;
	} = $props();

	type Calculation = {
		year: number;
		scores: { ferien: number; kompensationstage: number; ruhetage: number };
		soll: { ruhetage: number; kompensationstage: number };
		geplant: { ruhetage: number; kompensationstage: number };
		ferienAnteil: { ruhetage: number; kompensationstage: number };
		kuerzungen: { ruhetage: number; kompensationstage: number; ferien: number };
		aktuell: Partial<Record<AccountId, number>>;
		glz: {
			uebertragMinuten: number;
			monate: GlzMonat[];
			endsaldoMinuten: number;
			monateOhneSoll: number[];
		};
		log: CalculationLogEntry[];
	};

	let employeeDetails: { id: string; name: string; employeeIdentification: string } | null =
		$state(null);
	let calculation: Calculation | null = $state(null);

	onMount(async () => {
		const employeeResult = await sendWorkerDataMessage('QUERY_DB', 'GET_EMPLOYEE_BY_ID', {
			employeeId: props.employeeId
		});

		if (employeeResult.success) {
			employeeDetails = employeeResult.employee!;
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.employee_detail_error_fetch({ error: employeeResult.error ?? '' })
			});
		}
	});

	async function loadCalculation(year: number) {
		const calculationResult = await sendWorkerDataMessage('QUERY_DB', 'GET_EMPLOYEE_CALUCULATION', {
			employeeId: props.employeeId,
			year
		});

		// Wurde inzwischen ein anderes Jahr gewaehlt, ist diese Antwort veraltet.
		if (year !== $selectedYear) {
			return;
		}

		if (calculationResult.success) {
			calculation = calculationResult.calculation!;
		} else {
			alertQueue.queue({
				type: 'error',
				message: m.calc_error_fetch({ error: calculationResult.error ?? '' })
			});
		}
	}

	$effect(() => {
		loadCalculation($selectedYear);
	});

	// "Prognose" (scores.*) is the projected year-end balance computed by the rule
	// engine; "Aktuell" is the last known balance from a real SAP Zeitkonto snapshot.
	// Konto 5 (GLZ-Saldo) is computed in hours from the monthly Soll; without any
	// Soll entered there is nothing to compare, so its Prognose stays unavailable.
	const glzErfasst = $derived(!!calculation && calculation.glz.monateOhneSoll.length < 12);

	function monatsName(monat: number): string {
		return new Intl.DateTimeFormat(getLocale(), { month: 'long' }).format(
			new Date(2026, monat - 1, 1)
		);
	}

	const prognoseRows = $derived.by(() => {
		if (!calculation) {
			return [];
		}

		return (
			[
				{
					accountId: '5',
					label: m.calc_konto_glz(),
					prognose: glzErfasst ? calculation.glz.endsaldoMinuten / 60 : undefined
				},
				{ accountId: '9040', label: m.calc_konto_ferien(), prognose: calculation.scores.ferien },
				{
					accountId: '9046',
					label: m.calc_konto_ausgleichstage(),
					prognose: calculation.scores.kompensationstage
				},
				{ accountId: '9047', label: m.calc_konto_ruhetage(), prognose: calculation.scores.ruhetage }
			] satisfies { accountId: AccountId; label: string; prognose: number | undefined }[]
		).map((row) => {
			const aktuell = calculation!.aktuell[row.accountId] ?? 0;
			const differenz = row.prognose !== undefined ? row.prognose - aktuell : undefined;
			return { ...row, aktuell, differenz };
		});
	});

	function formatBalance(value: number): string {
		return `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;
	}

	function balanceClass(value: number): string {
		return value >= 0 ? 'text-success' : 'text-error';
	}

	// The engine's score for an account already starts at that account's Soll and
	// is reduced by 1 for every day charged against it, so the score itself IS the
	// remaining balance: positive = entitlement not yet used up (zu wenig genommen),
	// negative = more was scheduled than entitled (zu viel genommen).
	function verdictLabel(remaining: number): string {
		if (remaining < 0) {
			return m.calc_zu_viel({ count: Math.abs(remaining).toFixed(2) });
		}
		if (remaining > 0) {
			return m.calc_zu_wenig({ count: remaining.toFixed(2) });
		}
		return m.calc_ausgeglichen();
	}

	function verdictClass(remaining: number): string {
		if (remaining < 0) {
			return 'text-error';
		}
		if (remaining > 0) {
			return 'text-warning';
		}
		return 'text-success';
	}

	const rechnerCards = $derived.by(() => {
		if (!calculation) {
			return [];
		}

		return [
			{
				key: 'ruhetage',
				title: m.calc_card_ruhetage_title(),
				soll: calculation.soll.ruhetage,
				geplant: calculation.geplant.ruhetage,
				ferien: calculation.ferienAnteil.ruhetage,
				kuerzungen: calculation.kuerzungen.ruhetage,
				remaining: calculation.scores.ruhetage
			},
			{
				key: 'kompensationstage',
				title: m.calc_card_kompensationstage_title(),
				soll: calculation.soll.kompensationstage,
				geplant: calculation.geplant.kompensationstage,
				ferien: calculation.ferienAnteil.kompensationstage,
				kuerzungen: calculation.kuerzungen.kompensationstage,
				remaining: calculation.scores.kompensationstage
			}
		];
	});

	const kombiniertCard = $derived.by(() => {
		if (!calculation) {
			return null;
		}

		return {
			total:
				calculation.geplant.ruhetage +
				calculation.kuerzungen.ruhetage +
				calculation.ferienAnteil.ruhetage +
				calculation.geplant.kompensationstage +
				calculation.kuerzungen.kompensationstage +
				calculation.ferienAnteil.kompensationstage,
			remaining: calculation.scores.ruhetage + calculation.scores.kompensationstage
		};
	});
</script>

{#if props.showBack !== false}
	<button
		class="gap-1 duration-sbb ease-sbb text-neutral hover:text-primary mb-3 text-sm font-medium flex items-center transition-colors"
		onclick={() => navigateTo('caluclations')}
	>
		<ChevronLeft size={18} />
		{m.calc_detail_back()}
	</button>
{/if}

{#if employeeDetails && calculation}
	<PageHeader
		icon={Calculator}
		title={m.calc_detail_title({
			name: employeeDetails.name,
			employeeIdentification: employeeDetails.employeeIdentification
		})}
		subtitle={m.calc_detail_subtitle({ year: String(calculation.year) })}
	/>
	<div class="mt-3 flex justify-end">
		<YearSelect />
	</div>

	<div class="gap-4 mt-4 flex flex-col">
		<FehlendeTage
			employeeId={props.employeeId}
			jahr={calculation.year}
			onchange={() => loadCalculation($selectedYear)}
		/>
		<div class="bg-base-100 rounded-3xl p-4">
			<h3 class="text-xl mb-4 w-full text-center">{m.calc_prognose_title()}</h3>
			<div class="overflow-x-auto">
				<table class="table w-full">
					<thead>
						<tr>
							<th>{m.calc_prognose_konto()}</th>
							<th>{m.calc_prognose_beschreibung()}</th>
							<th>{m.calc_prognose_aktuell()}</th>
							<th>{m.calc_prognose_prognose()}</th>
							<th>{m.calc_prognose_differenz()}</th>
						</tr>
					</thead>
					<tbody>
						{#each prognoseRows as row (row.accountId)}
							<tr>
								<td>{row.accountId}</td>
								<td>{row.label}</td>
								<td>{row.aktuell.toFixed(2)}</td>
								<td>{row.prognose !== undefined ? row.prognose.toFixed(2) : '–'}</td>
								<td class={row.differenz !== undefined ? balanceClass(row.differenz) : ''}>
									{row.differenz !== undefined ? formatBalance(row.differenz) : '–'}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if !glzErfasst}
				<p class="text-xs mt-2 opacity-60">{m.calc_glz_kein_soll()}</p>
			{/if}
		</div>

		<div class="bg-base-100 rounded-3xl p-4">
			<h3 class="text-xl w-full text-center">
				{m.calc_glz_title({ year: String(calculation.year) })}
			</h3>
			<p class="text-sm mt-1 text-center opacity-70">
				{m.calc_glz_subtitle({ uebertrag: formatSaldo(calculation.glz.uebertragMinuten) })}
			</p>
			<div class="mt-4 overflow-x-auto">
				<table class="table w-full">
					<thead>
						<tr>
							<th>{m.calc_glz_monat()}</th>
							<th>{m.calc_glz_soll()}</th>
							<th>{m.calc_glz_ist()}</th>
							<th>{m.calc_glz_geschaetzt()}</th>
							<th>{m.calc_glz_ueberzeit()}</th>
							<th>{m.calc_glz_saldo()}</th>
							<th>{m.calc_glz_sap_saldo()}</th>
						</tr>
					</thead>
					<tbody>
						{#each calculation.glz.monate as monat (monat.monat)}
							<tr class={monat.sollMinuten === null ? 'opacity-50' : ''}>
								<td>
									{monatsName(monat.monat)}
									{#if monat.sapTage > 0}
										<span class="badge badge-sm badge-primary ml-1">SAP</span>
									{/if}
								</td>
								<td>{monat.sollMinuten === null ? '–' : formatStunden(monat.sollMinuten)}</td>
								<td>{formatStunden(monat.istMinuten)}</td>
								<td>{monat.geschaetztMinuten > 0 ? formatStunden(monat.geschaetztMinuten) : '–'}</td
								>
								<td>{monat.ueberzeitMinuten > 0 ? formatStunden(monat.ueberzeitMinuten) : '–'}</td>
								<td class={balanceClass(monat.saldoMinuten)}>{formatSaldo(monat.saldoMinuten)}</td>
								<td>
									{#if monat.sapSaldoMinuten != null}
										<span class={balanceClass(monat.sapSaldoMinuten)}>
											{formatSaldo(monat.sapSaldoMinuten)}
										</span>
									{:else}
										–
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<div class="bg-base-200 rounded-2xl p-4 mt-4 text-sm gap-2 flex flex-col opacity-70">
				{#if calculation.glz.monateOhneSoll.length > 0}
					<p>
						{m.calc_glz_monate_ohne_soll({
							monate: calculation.glz.monateOhneSoll.map(monatsName).join(', ')
						})}
					</p>
				{/if}
				<p>{m.calc_glz_regeln()}</p>
			</div>
		</div>

		<div class="bg-base-100 rounded-3xl p-4">
			<h3 class="text-xl w-full text-center">
				{m.calc_ruhetag_rechner_title({ year: String(calculation.year) })}
			</h3>
			<p class="text-sm mt-1 text-center opacity-70">
				{m.calc_ruhetag_rechner_subtitle({
					from: `${calculation.year}-01-01`,
					to: `${calculation.year}-12-31`,
					ruhetageSoll: String(calculation.soll.ruhetage),
					kompensationstageSoll: String(calculation.soll.kompensationstage)
				})}
			</p>

			<div class="md:grid-cols-3 gap-4 mt-4 grid grid-cols-1">
				{#each rechnerCards as card (card.key)}
					<div class="bg-base-200 rounded-2xl p-4">
						<p class="text-xs uppercase opacity-60">{card.title}</p>
						<p class="font-semibold mt-1">
							{m.calc_card_soll()}: {card.soll} | {m.calc_card_geplant()}: {card.geplant} | {m.calc_card_ferien()}:
							{card.ferien} | {m.calc_card_gekuerzt()}: {card.kuerzungen} | {m.calc_card_geschaetzt()}:
							0
						</p>
						<p class={`mt-2 ${verdictClass(card.remaining)}`}>
							{verdictLabel(card.remaining)}
						</p>
					</div>
				{/each}

				{#if kombiniertCard}
					<div class="bg-base-200 rounded-2xl p-4">
						<p class="text-xs uppercase opacity-60">{m.calc_card_kombiniert_title()}</p>
						<p class="font-semibold mt-1">{m.calc_card_total()}: {kombiniertCard.total}</p>
						<p class={`mt-2 ${verdictClass(kombiniertCard.remaining)}`}>
							{verdictLabel(kombiniertCard.remaining)}
						</p>
					</div>
				{/if}
			</div>

			<div class="bg-base-200 rounded-2xl p-4 mt-4 text-sm gap-2 flex flex-col opacity-70">
				<p>{m.calc_saturdays_note({ count: String(calculation.soll.kompensationstage) })}</p>
				<p>{m.calc_estimation_note()}</p>
			</div>
		</div>

		<div class="bg-base-100 rounded-3xl p-4">
			<h3 class="text-xl mb-4 w-full text-center">{m.calc_log_title()}</h3>
			{#if calculation.log.length === 0}
				<p class="text-sm text-center opacity-60">{m.calc_log_empty()}</p>
			{:else}
				<div class="max-h-96 overflow-x-auto overflow-y-auto">
					<table class="table w-full">
						<thead>
							<tr>
								<th>{m.calc_log_date()}</th>
								<th>{m.calc_log_tour()}</th>
								<th>{m.calc_log_konto()}</th>
								<th>{m.calc_log_rule()}</th>
								<th>{m.calc_log_delta()}</th>
							</tr>
						</thead>
						<tbody>
							{#each calculation.log as entry, i (i)}
								<tr>
									<td>{entry.date}</td>
									<td>{entry.tourLabel}</td>
									<td>{entry.outcome.kind === 'apply' ? entry.outcome.accountId : '–'}</td>
									<td>
										{entry.outcome.kind === 'apply' ? entry.outcome.rule : entry.outcome.reason}
									</td>
									<td class={entry.outcome.kind === 'apply' ? 'text-error' : 'opacity-60'}>
										{entry.outcome.kind === 'apply' ? entry.outcome.delta : '–'}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	</div>
{:else}
	<div class="bg-base-100 rounded-t-3xl p-4">
		<h1 class="text-2xl w-full text-center">{m.calc_detail_loading()}</h1>
	</div>
{/if}
