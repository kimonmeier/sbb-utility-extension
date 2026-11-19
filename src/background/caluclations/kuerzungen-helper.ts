import { SopreTourType } from '$background/api/types/sopretypes';
import { coundDaysinYear as countDaysinYear, countSaturdaysInYear } from './date-helper';
import { isAbwesend } from './tour-helper';
import type { KuerzungenChargeAccount, TourRow } from './types';

/** Ziffer 29 Abs. 2: bis zu so vielen Abwesenheitstagen pro Jahr wird nicht gekuerzt. */
const FREIGRENZE_TAGE = 5;
/** Ziffer 72 GAV: Ruhetage pro Jahr, Basis der RT-Kuerzung. */
const RUHETAGE_PRO_JAHR = 63;
/** Anhang 4: Ferien werden erst ab so vielen Tagen gekuerzt. */
const FERIEN_SCHWELLE_ABWESENHEIT = 90;
const FERIEN_SCHWELLE_UNBEZAHLT = 30;

/**
 * Verteilt die RT-, CT- und Ferienkuerzungen eines Jahres auf die
 * Abwesenheitstage.
 *
 * Wie in SAP fortlaufend: die Tage werden chronologisch gezaehlt, und eine
 * Kuerzung faellt auf den Tag, an dem die bisherige Anzahl Abwesenheitstage sie
 * ausloest. Eine spaetere Abwesenheit kuerzt so nie rueckwirkend einen
 * frueheren Monat. Am Jahresende ergibt sich dieselbe Anzahl wie bei einer
 * Rechnung ueber das ganze Jahr; ein Tag kann mehrere Kuerzungen tragen
 * (z. B. RT und CT beim Ueberschreiten der Freigrenze).
 */
export function collectKuerzungenChargeTargets(
	touren: TourRow[],
	year: number,
	ferienAnspruchInTagen: number
): Map<number, KuerzungenChargeAccount[]> {
	const kuerzungen = new Map<number, KuerzungenChargeAccount[]>();
	const tageImJahr = countDaysinYear(year);
	const samstage = countSaturdaysInYear(year);

	const abwesenheiten = touren
		.filter((tour) => isAbwesend(tour.abkuerzung))
		.sort((a, b) => a.datum.getTime() - b.datum.getTime());

	let anzahl = 0;
	let unbezahlt = 0;
	const gebucht = { '9046': 0, '9047': 0, '9040': 0 };

	for (const tour of abwesenheiten) {
		anzahl += 1;
		if (tour.abkuerzung === SopreTourType.UNBEZAHLTER_URLAUB) {
			unbezahlt += 1;
		}

		const soll = { '9046': 0, '9047': 0, '9040': 0 };
		if (anzahl > FREIGRENZE_TAGE) {
			soll['9046'] = Math.round((samstage * anzahl) / tageImJahr);
			soll['9047'] = Math.floor((RUHETAGE_PRO_JAHR * anzahl) / tageImJahr);
		}
		const anrechenbar =
			Math.max(0, unbezahlt - FERIEN_SCHWELLE_UNBEZAHLT) +
			Math.max(0, anzahl - unbezahlt - FERIEN_SCHWELLE_ABWESENHEIT);
		soll['9040'] = Math.floor((ferienAnspruchInTagen * anrechenbar) / tageImJahr);

		const amTag: KuerzungenChargeAccount[] = [];
		for (const konto of ['9046', '9047', '9040'] as const) {
			for (; gebucht[konto] < soll[konto]; gebucht[konto] += 1) {
				amTag.push(konto);
			}
		}

		if (amTag.length > 0) {
			kuerzungen.set(tour.datum.getTime(), amTag);
		}
	}

	return kuerzungen;
}
