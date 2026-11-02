import { SopreTourType } from '$background/api/types/sopretypes';
import type { FerienChargeAccount, TourRow } from './types';
import { toZonedDateKey, weekdayOfDateKey } from './date-helper';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Eine Ferienwoche im Block: CT, RT, 5 Arbeitstage, CT -- jede weitere Woche 7 Tage. */
const ERSTE_WOCHE_TAGE = 8;
const WEITERE_WOCHE_TAGE = 7;
const SAMSTAG = 6;

export function collectFerienChargeTargets(tours: TourRow[]): Map<number, FerienChargeAccount> {
	const targets = new Map<number, FerienChargeAccount>();

	// Ein Ferieneinzeltag (FE) ersetzt immer einen Arbeitstag und gehoert zu
	// keiner Ferienwoche.
	for (const tour of tours) {
		if (tour.abkuerzung === SopreTourType.FERIEN_EINZELTAG) {
			targets.set(tour.datum.getTime(), '9040');
		}
	}

	const holidays = tours
		.filter((tour) => tour.abkuerzung === SopreTourType.FERIEN)
		.map((tour) => tour.datum.getTime())
		.sort((a, b) => a - b);

	for (const chunk of groupToChunks(holidays)) {
		const { einzeltage, block } = trenneEinzeltage(chunk);
		setTargetKonto(einzeltage, '9040', targets);
		assignChunkChargeTargets(block, targets);
	}

	return targets;
}

/**
 * Ein Ferienblock besteht aus ganzen Wochen (8 Tage fuer die erste, 7 fuer jede
 * weitere). Bleiben Tage uebrig, wurden einzelne Ferientage an den Block
 * angehaengt; ohne Abspaltung wuerde das Raster CT/RT/Arbeitstage verrutschen.
 * Die Einzeltage liegen dort, wo der Block danach an einem Samstag beginnt --
 * so liegen Ferienwochen im Tourenplan. Passt das nirgends, gelten sie als
 * vorangestellt.
 */
function trenneEinzeltage(chunk: number[]): { einzeltage: number[]; block: number[] } {
	if (chunk.length <= ERSTE_WOCHE_TAGE) {
		return { einzeltage: [], block: chunk };
	}

	const ueberzaehlig = (chunk.length - ERSTE_WOCHE_TAGE) % WEITERE_WOCHE_TAGE;
	if (ueberzaehlig === 0) {
		return { einzeltage: [], block: chunk };
	}

	let davor = ueberzaehlig;
	for (let kandidat = 0; kandidat <= ueberzaehlig; kandidat += 1) {
		if (weekdayOfDateKey(toZonedDateKey(new Date(chunk[kandidat]))) === SAMSTAG) {
			davor = kandidat;
			break;
		}
	}

	const danach = ueberzaehlig - davor;
	return {
		einzeltage: [...chunk.slice(0, davor), ...chunk.slice(chunk.length - danach)],
		block: chunk.slice(davor, chunk.length - danach)
	};
}

function groupToChunks(sortedDays: number[]): number[][] {
	const chunks: number[][] = [];
	let current: number[] = [];

	for (const day of sortedDays) {
		const previous = current.at(-1);
		const isConsecutive = previous != null && day - previous <= ONE_DAY_MS + 1;

		if (current.length === 0 || isConsecutive) {
			current.push(day);
			continue;
		}

		chunks.push(current);
		current = [day];
	}

	if (current.length > 0) {
		chunks.push(current);
	}

	return chunks;
}

function assignChunkChargeTargets(
	chunk: number[],
	chargeTargets: Map<number, FerienChargeAccount>
) {
	if (chunk.length < 5) {
		setTargetKonto(chunk, '9040', chargeTargets);
		return;
	}

	const firstWindow = chunk.slice(0, 8);
	setTargetKonto(firstWindow.slice(0, 1), '9046', chargeTargets);
	setTargetKonto(firstWindow.slice(1, 2), '9047', chargeTargets);
	setTargetKonto(firstWindow.slice(2, 7), '9040', chargeTargets);
	setTargetKonto(firstWindow.slice(7, 8), '9046', chargeTargets);

	for (let index = 8; index < chunk.length; index += 7) {
		const window = chunk.slice(index, index + 7);
		setTargetKonto(window.slice(0, 1), '9047', chargeTargets);
		setTargetKonto(window.slice(1, 6), '9040', chargeTargets);
		setTargetKonto(window.slice(6, 7), '9046', chargeTargets);
	}
}

function setTargetKonto(
	days: number[],
	account: FerienChargeAccount,
	chargeTargets: Map<number, FerienChargeAccount>
) {
	for (const day of days) {
		chargeTargets.set(day, account);
	}
}
