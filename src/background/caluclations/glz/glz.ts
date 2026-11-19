import { SopreTourType } from '$background/api/types/sopretypes';
import { toZonedDateKey } from '$background/caluclations/date-helper';
import {
	isAbwesend,
	isFerienType,
	isKompensationstagType,
	isReserveType,
	isRuhetagType
} from '$background/caluclations/tour-helper';
import type { AccountId, FerienChargeAccount, TourRow } from '$background/caluclations/types';

/** Pauschale Tagesgutschrift fuer Tage ohne eigene Zeit: 41 h / 5 = 8.2 h. */
export const GLZ_TAGESZEIT_MINUTEN = 492;

/**
 * Woher die Minuten eines Tages stammen:
 * - bezahlt: bezahlteZeit aus dem Tourendetail
 * - pauschal: 8.2 h fuer einen Abwesenheits- oder Ferientag, der als Arbeitstag zaehlt
 * - geschaetzt: 8.2 h fuer einen Arbeitstag ohne bekannte Zeit (Hochrechnung, fehlendes Detail)
 * - keine: der Tag zaehlt nicht zum GLZ-Konto
 */
export type GlzQuelle = 'bezahlt' | 'pauschal' | 'geschaetzt' | 'keine';

export interface GlzTag {
	dateKey: string;
	minuten: number;
	quelle: GlzQuelle;
}

export interface GlzKontext {
	ferienChargeTargets: Map<number, FerienChargeAccount>;
	kuerzungenChargeTargets: Map<number, AccountId>;
	/** Zeitpunkte (datum.getTime()) der hochgerechneten Tage. */
	hochgerechnet: Set<number>;
}

/** Ein Tag, der einem RT- oder CT-Konto belastet wird, ist kein Arbeitstag. */
function istRuheOderAusgleichstag(account: AccountId | undefined): boolean {
	return account === '9046' || account === '9047';
}

function mitZeit(tour: TourRow, ctx: GlzKontext): Omit<GlzTag, 'dateKey'> {
	if (tour.bezahlteZeit != null && !ctx.hochgerechnet.has(tour.datum.getTime())) {
		return { minuten: tour.bezahlteZeit, quelle: 'bezahlt' };
	}
	return { minuten: GLZ_TAGESZEIT_MINUTEN, quelle: 'geschaetzt' };
}

export function glzFuerTag(tour: TourRow, ctx: GlzKontext): GlzTag {
	const dateKey = toZonedDateKey(tour.datum);
	const zeit = tour.datum.getTime();
	const keine: GlzTag = { dateKey, minuten: 0, quelle: 'keine' };
	const pauschal: GlzTag = { dateKey, minuten: GLZ_TAGESZEIT_MINUTEN, quelle: 'pauschal' };

	if (isRuhetagType(tour.abkuerzung) || isKompensationstagType(tour.abkuerzung)) {
		return keine;
	}

	// Ein Ferienblock enthaelt seine eigenen RT/CT; nur die Arbeitstage darin zaehlen.
	if (isFerienType(tour.abkuerzung)) {
		return istRuheOderAusgleichstag(ctx.ferienChargeTargets.get(zeit)) ? keine : pauschal;
	}

	if (tour.abkuerzung === SopreTourType.UNBEZAHLTER_URLAUB) {
		return keine;
	}

	// Bei laengerer Abwesenheit werden einzelne Tage als RT/CT gekuerzt; die
	// geben keine Zeit, alle anderen zaehlen wie ein Arbeitstag.
	if (isAbwesend(tour.abkuerzung)) {
		return istRuheOderAusgleichstag(ctx.kuerzungenChargeTargets.get(zeit)) ? keine : pauschal;
	}

	if (tour.abkuerzung === SopreTourType.WOHNUNGSWECHSEL) {
		return pauschal;
	}

	if (tour.tourNumber || isReserveType(tour.abkuerzung)) {
		return { dateKey, ...mitZeit(tour, ctx) };
	}

	return keine;
}

export interface GlzMonat {
	/** 1 = Januar .. 12 = Dezember */
	monat: number;
	sollMinuten: number | null;
	istMinuten: number;
	/** Anteil von istMinuten, der auf der 8.2-h-Schaetzung beruht. */
	geschaetztMinuten: number;
	/** Saldo am Monatsende inkl. Uebertrag; ohne Soll zaehlt der Monat nicht. */
	saldoMinuten: number;
}

export interface GlzErgebnis {
	uebertragMinuten: number;
	monate: GlzMonat[];
	endsaldoMinuten: number;
	/** Monate ohne erfasstes Soll; ihr Ist fliesst nicht in den Saldo ein. */
	monateOhneSoll: number[];
	tage: GlzTag[];
}

/**
 * Rechnet den GLZ-Saldo eines Jahres: pro Monat Ist minus Soll, aufsummiert ab
 * dem Uebertrag aus dem Vorjahr.
 *
 * @param sollProMonat 12 Eintraege in Minuten, null = nicht erfasst
 */
export function berechneGlz(
	touren: TourRow[],
	ctx: GlzKontext,
	sollProMonat: (number | null)[],
	uebertragMinuten: number
): GlzErgebnis {
	const tage = touren.map((tour) => glzFuerTag(tour, ctx));

	const istProMonat = Array<number>(12).fill(0);
	const geschaetztProMonat = Array<number>(12).fill(0);
	for (const tag of tage) {
		const index = Number(tag.dateKey.slice(5, 7)) - 1;
		istProMonat[index] += tag.minuten;
		if (tag.quelle === 'geschaetzt') {
			geschaetztProMonat[index] += tag.minuten;
		}
	}

	let saldo = uebertragMinuten;
	const monate: GlzMonat[] = [];
	const monateOhneSoll: number[] = [];
	for (let index = 0; index < 12; index += 1) {
		const soll = sollProMonat[index] ?? null;
		if (soll === null) {
			monateOhneSoll.push(index + 1);
		} else {
			saldo += istProMonat[index] - soll;
		}
		monate.push({
			monat: index + 1,
			sollMinuten: soll,
			istMinuten: istProMonat[index],
			geschaetztMinuten: geschaetztProMonat[index],
			saldoMinuten: saldo
		});
	}

	return { uebertragMinuten, monate, endsaldoMinuten: saldo, monateOhneSoll, tage };
}
