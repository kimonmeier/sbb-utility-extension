/**
 * Liest die SAP-"Zeitnachweisliste" (Reportausgabe) aus ihren Textzeilen.
 * Ein PDF kann mehrere Monate enthalten; jeder beginnt mit
 * "Auswertungszeitraum TT.MM.JJJJ bis TT.MM.JJJJ".
 *
 * Alle Werte im Report sind Dezimalstunden ("7.19"), ein Minus steht hinten
 * ("33.53-").
 */

export interface ZeitnachweisTag {
	dateKey: string;
	/** "Mo", "Ruhetag", "Dif. Urspr.Arbeitssc", ... */
	text: string;
	istMinuten: number;
	nachtdienst1Minuten: number;
	nachtdienst2Minuten: number;
	pausenzuschlagMinuten: number;
	/** Ist plus Zuschlaege: das, was ins GLZ-Konto zaehlt. */
	totalMinuten: number;
	ueberzeitMinuten: number;
}

export interface ZeitnachweisMonat {
	jahr: number;
	monat: number;
	personalnummer: string | null;
	name: string | null;
	tage: ZeitnachweisTag[];
	sollMinuten: number | null;
	istMinuten: number | null;
	/** GLZ-Saldo aus dem Vormonat (Uebertrag). */
	vorperiodeMinuten: number | null;
	saldoMonatMinuten: number | null;
	saldoGesamtMinuten: number | null;
}

const ZEIT = /^\d{1,2}:\d{2}$/;
const STUNDEN = /^\d+\.\d{2}-?$/;
/** Ist, NaDst1, NaDst2, Pausz, Total, Ueberz1, Ueberz2, NaDst3, Pikett */
const SUMMEN_SPALTEN = 9;

export function stundenZuMinuten(wert: string): number {
	const negativ = wert.endsWith('-');
	const minuten = Math.round(Number(wert.replace('-', '')) * 60);
	return negativ ? -minuten : minuten;
}

/** Die neun Summenspalten einer Tageszeile, oder null wenn die Zeile keine hat. */
function summenSpalten(tokens: string[]): number[] | null {
	let rest = tokens;
	// "Beginn Ende erf." steht vor den Summen; erf. gehoert nicht dazu.
	const zeitIndex = tokens.findIndex(
		(token, index) => ZEIT.test(token) && ZEIT.test(tokens[index + 1] ?? '')
	);
	if (zeitIndex >= 0) {
		rest = tokens.slice(zeitIndex + 3);
	}

	const zahlen = rest.filter((token) => STUNDEN.test(token));
	if (zahlen.length < SUMMEN_SPALTEN) {
		return null;
	}
	return zahlen.slice(0, SUMMEN_SPALTEN).map(stundenZuMinuten);
}

function tagesText(tokens: string[]): string {
	const ende = tokens.findIndex((token) => ZEIT.test(token) || STUNDEN.test(token));
	return tokens.slice(1, ende < 0 ? undefined : ende).join(' ');
}

function wertNach(zeile: string, beschriftung: RegExp): number | null {
	const treffer = zeile.match(beschriftung);
	return treffer ? stundenZuMinuten(treffer[1]) : null;
}

export function parseZeitnachweis(zeilen: string[]): ZeitnachweisMonat[] {
	const monate: ZeitnachweisMonat[] = [];
	let monat: ZeitnachweisMonat | null = null;
	let tag: { dateKey: string; text: string; erledigt: boolean } | null = null;
	let personalnummer: string | null = null;
	let name: string | null = null;

	for (const roh of zeilen) {
		const zeile = roh.replace(/\s+/g, ' ').trim();
		if (!zeile) {
			continue;
		}

		const mitarbeiter = zeile.match(/^Mitarbeiter:\s*(\d+)\s+(.+)$/);
		if (mitarbeiter) {
			personalnummer = mitarbeiter[1];
			name = mitarbeiter[2].trim();
			continue;
		}

		const zeitraum = zeile.match(/Auswertungszeitraum (\d{2})\.(\d{2})\.(\d{4}) bis/);
		if (zeitraum) {
			monat = {
				jahr: Number(zeitraum[3]),
				monat: Number(zeitraum[2]),
				personalnummer,
				name,
				tage: [],
				sollMinuten: null,
				istMinuten: null,
				vorperiodeMinuten: null,
				saldoMonatMinuten: null,
				saldoGesamtMinuten: null
			};
			monate.push(monat);
			tag = null;
			continue;
		}

		if (!monat) {
			continue;
		}

		// Summenuebersicht: linke und rechte Spalte stehen auf derselben Zeile.
		monat.sollMinuten = wertNach(zeile, /Sollzeit (\S+)/) ?? monat.sollMinuten;
		monat.istMinuten = wertNach(zeile, /(?<!Kürzung )Istzeit (\S+)/) ?? monat.istMinuten;
		monat.vorperiodeMinuten = wertNach(zeile, /^Vorperiode (\S+)/) ?? monat.vorperiodeMinuten;
		monat.saldoMonatMinuten = wertNach(zeile, /^Aktueller Monat (\S+)/) ?? monat.saldoMonatMinuten;
		monat.saldoGesamtMinuten = wertNach(zeile, /^Gesamt (\S+)/) ?? monat.saldoGesamtMinuten;
		if (zeile.startsWith('Summenübersicht')) {
			tag = null;
			continue;
		}

		if (zeile.startsWith('Wochen-Summation')) {
			continue;
		}

		const tokens = zeile.split(' ');
		const neuerTag = tokens[0].match(/^(\d{1,2})$/);
		if (
			neuerTag &&
			Number(neuerTag[1]) >= 1 &&
			Number(neuerTag[1]) <= 31 &&
			tokens.length > 1 &&
			!ZEIT.test(tokens[1])
		) {
			const tagNummer = Number(neuerTag[1]);
			const dateKey = `${monat.jahr}-${String(monat.monat).padStart(2, '0')}-${String(tagNummer).padStart(2, '0')}`;
			tag = { dateKey, text: tagesText(tokens), erledigt: false };
		}

		if (!tag || tag.erledigt) {
			continue;
		}

		const summen = summenSpalten(tokens);
		if (summen) {
			const [ist, nachtdienst1, nachtdienst2, pausenzuschlag, total, ueberzeit] = summen;
			monat.tage.push({
				dateKey: tag.dateKey,
				text: tag.text,
				istMinuten: ist,
				nachtdienst1Minuten: nachtdienst1,
				nachtdienst2Minuten: nachtdienst2,
				pausenzuschlagMinuten: pausenzuschlag,
				totalMinuten: total,
				ueberzeitMinuten: ueberzeit
			});
			tag.erledigt = true;
		}
	}

	return monate;
}
