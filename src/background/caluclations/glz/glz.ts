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

/** Ab so vielen Minuten ueber das urspruengliche Schichtende geht alles auf Ueberzeit 1. */
export const UEBERZEIT_SCHWELLE_MINUTEN = 15;

/**
 * Woher die Minuten eines Tages stammen:
 * - bezahlt: bezahlteZeit aus dem Tourendetail
 * - pauschal: 8.2 h fuer einen Abwesenheits- oder Ferientag, der als Arbeitstag zaehlt
 * - geschaetzt: 8.2 h fuer einen Arbeitstag ohne bekannte Zeit (Hochrechnung, fehlendes Detail)
 * - keine: der Tag zaehlt nicht zum GLZ-Konto
 * - sap: Wert aus einem importierten SAP-Zeitnachweis, geht allem vor
 */
export type GlzQuelle = 'bezahlt' | 'pauschal' | 'geschaetzt' | 'keine' | 'sap';

export interface GlzTag {
	dateKey: string;
	minuten: number;
	quelle: GlzQuelle;
	/** Zeit, die auf Ueberzeit 1 geht und deshalb nicht in minuten steckt. */
	ueberzeitMinuten: number;
	/** Gutschrift "Dif. Urspr. Arbeitsschicht", in minuten enthalten. */
	difMinuten: number;
}

/** Ein Tag aus dem SAP-Zeitnachweis. */
export interface SapTag {
	/** Spalte "Total": Ist inkl. Nacht- und Pausenzuschlaegen. */
	totalMinuten: number;
	ueberzeitMinuten: number;
}

export interface GlzKontext {
	ferienChargeTargets: Map<number, FerienChargeAccount>;
	kuerzungenChargeTargets: Map<number, AccountId>;
	/** Zeitpunkte (datum.getTime()) der hochgerechneten Tage. */
	hochgerechnet: Set<number>;
	/** Importierte SAP-Tage nach "YYYY-MM-DD"; ersetzen die eigene Rechnung. */
	sapTage?: Map<string, SapTag>;
}

function minutenZwischen(von: Date, bis: Date): number {
	return Math.round((bis.getTime() - von.getTime()) / 60_000);
}

/**
 * Was SAP gegenueber der urspruenglich zugeteilten Schicht korrigiert:
 * - Arbeit nach deren Ende geht ab 15 Minuten vollstaendig auf Ueberzeit 1.
 * - Bleibt die Arbeitszeit darunter, wird die Differenz gutgeschrieben.
 * Ohne Ersatzschicht dient das geplante Ende (Verspaetung am Tag) als Grenze.
 */
export function ursprungsKorrektur(tour: TourRow): {
	ueberzeitMinuten: number;
	difMinuten: number;
} {
	const referenzEnde =
		tour.originalEndTime ??
		(tour.initialEndTime && tour.endTime && tour.initialEndTime < tour.endTime
			? tour.initialEndTime
			: null);

	let ueberzeitMinuten = 0;
	if (referenzEnde && tour.endTime && tour.endTime > referenzEnde) {
		const danach = minutenZwischen(referenzEnde, tour.endTime);
		ueberzeitMinuten = danach >= UEBERZEIT_SCHWELLE_MINUTEN ? danach : 0;
	}

	let difMinuten = 0;
	if (tour.originalArbeitszeit != null && tour.arbeitszeit != null) {
		difMinuten = Math.max(0, tour.originalArbeitszeit - (tour.arbeitszeit - ueberzeitMinuten));
	}

	return { ueberzeitMinuten, difMinuten };
}

/** Ein Tag, der einem RT- oder CT-Konto belastet wird, ist kein Arbeitstag. */
function istRuheOderAusgleichstag(account: AccountId | undefined): boolean {
	return account === '9046' || account === '9047';
}

function mitZeit(tour: TourRow, ctx: GlzKontext): Omit<GlzTag, 'dateKey'> {
	if (tour.bezahlteZeit != null && !ctx.hochgerechnet.has(tour.datum.getTime())) {
		const { ueberzeitMinuten, difMinuten } = ursprungsKorrektur(tour);
		return {
			minuten: tour.bezahlteZeit - ueberzeitMinuten + difMinuten,
			quelle: 'bezahlt',
			ueberzeitMinuten,
			difMinuten
		};
	}
	return {
		minuten: GLZ_TAGESZEIT_MINUTEN,
		quelle: 'geschaetzt',
		ueberzeitMinuten: 0,
		difMinuten: 0
	};
}

export function glzFuerTag(tour: TourRow, ctx: GlzKontext): GlzTag {
	const dateKey = toZonedDateKey(tour.datum);
	const zeit = tour.datum.getTime();

	const sap = ctx.sapTage?.get(dateKey);
	if (sap) {
		return {
			dateKey,
			minuten: sap.totalMinuten,
			quelle: 'sap',
			ueberzeitMinuten: sap.ueberzeitMinuten,
			difMinuten: 0
		};
	}

	const ohne = { ueberzeitMinuten: 0, difMinuten: 0 };
	const keine: GlzTag = { dateKey, minuten: 0, quelle: 'keine', ...ohne };
	const pauschal: GlzTag = { dateKey, minuten: GLZ_TAGESZEIT_MINUTEN, quelle: 'pauschal', ...ohne };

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

	// Ein Abwesenheitstag zaehlt 8.2 h; jede RT/CT-Kuerzung auf dem Tag zieht
	// wieder 8.2 h ab. SAP bucht dabei auch RT und CT auf denselben Tag
	// (Total -8.2 h); die App verteilt hoechstens eine Kuerzung pro Tag, die
	// Summe ueber die Tage ist dieselbe.
	if (isAbwesend(tour.abkuerzung)) {
		const kuerzungen = istRuheOderAusgleichstag(ctx.kuerzungenChargeTargets.get(zeit)) ? 1 : 0;
		return { ...pauschal, minuten: GLZ_TAGESZEIT_MINUTEN * (1 - kuerzungen) };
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
	/** Auf Ueberzeit 1 gebucht, nicht im Ist. */
	ueberzeitMinuten: number;
	/** Tage des Monats, deren Wert aus dem SAP-Zeitnachweis stammt. */
	sapTage: number;
	/** GLZ-Saldo Ende Monat laut importiertem SAP-Zeitnachweis, zum Vergleich. */
	sapSaldoMinuten?: number | null;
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
	const tageNachDatum = new Map<string, GlzTag>();
	for (const tour of touren) {
		const tag = glzFuerTag(tour, ctx);
		tageNachDatum.set(tag.dateKey, tag);
	}
	// SAP-Tage, die die App gar nicht kennt, zaehlen trotzdem.
	for (const [dateKey, sap] of ctx.sapTage ?? []) {
		if (!tageNachDatum.has(dateKey)) {
			tageNachDatum.set(dateKey, {
				dateKey,
				minuten: sap.totalMinuten,
				quelle: 'sap',
				ueberzeitMinuten: sap.ueberzeitMinuten,
				difMinuten: 0
			});
		}
	}
	const tage = [...tageNachDatum.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

	const istProMonat = Array<number>(12).fill(0);
	const geschaetztProMonat = Array<number>(12).fill(0);
	const ueberzeitProMonat = Array<number>(12).fill(0);
	const sapTageProMonat = Array<number>(12).fill(0);
	for (const tag of tage) {
		const index = Number(tag.dateKey.slice(5, 7)) - 1;
		istProMonat[index] += tag.minuten;
		ueberzeitProMonat[index] += tag.ueberzeitMinuten;
		if (tag.quelle === 'geschaetzt') {
			geschaetztProMonat[index] += tag.minuten;
		}
		if (tag.quelle === 'sap') {
			sapTageProMonat[index] += 1;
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
			ueberzeitMinuten: ueberzeitProMonat[index],
			sapTage: sapTageProMonat[index],
			saldoMinuten: saldo
		});
	}

	return { uebertragMinuten, monate, endsaldoMinuten: saldo, monateOhneSoll, tage };
}
