import type { SBBUtilityTouren, touren } from '$background/db/schema';
import { addDaysToDateKey, parseZonedDateTime } from '$background/caluclations/date-helper';
import type { TourenDetailRequest } from './types/sopretypes';

type PersistedTour = typeof touren.$inferSelect;

/** Details, die aelter sind, werden beim naechsten Sync neu geladen. */
const DETAIL_MAX_ALTER_MS = 30 * 24 * 60 * 60 * 1000;

export function parseDurationToMinutes(value?: string | null): number | undefined {
	const trimmed = value?.trim();
	if (!trimmed) {
		return undefined;
	}

	if (/^\d+$/.test(trimmed)) {
		return parseInt(trimmed, 10);
	}

	const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
	if (hhmmMatch) {
		const hours = parseInt(hhmmMatch[1], 10);
		const minutes = parseInt(hhmmMatch[2], 10);
		const seconds = hhmmMatch[3] ? parseInt(hhmmMatch[3], 10) : 0;
		return hours * 60 + minutes + (seconds >= 30 ? 1 : 0);
	}

	const isoMatch = trimmed.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/i);
	if (isoMatch) {
		const hours = isoMatch[1] ? parseInt(isoMatch[1], 10) : 0;
		const minutes = isoMatch[2] ? parseInt(isoMatch[2], 10) : 0;
		return hours * 60 + minutes;
	}

	const humanMatch = trimmed.match(/^(\d+)\s*h(?:\s*(\d+)\s*m?)?$/i);
	if (humanMatch) {
		const hours = parseInt(humanMatch[1], 10);
		const minutes = humanMatch[2] ? parseInt(humanMatch[2], 10) : 0;
		return hours * 60 + minutes;
	}

	return undefined;
}

/**
 * Liest einen Zeitpunkt aus dem Tourendetail. Die API liefert je nach Feld
 * eine volle Datumszeit oder nur "HH:mm"; eine reine Uhrzeit vor `nichtVor`
 * gehoert zum Folgetag (Schicht ueber Mitternacht).
 */
export function parseDetailZeitpunkt(
	value: string | null | undefined,
	dateKey: string,
	nichtVor?: Date | null
): Date | null {
	const text = value?.trim();
	if (!text) {
		return null;
	}

	if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
		const datum = new Date(text);
		return Number.isNaN(datum.getTime()) ? null : datum;
	}

	try {
		if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
			return parseZonedDateTime(text.replace(/\.\d+$/, ''));
		}

		const uhrzeit = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
		if (!uhrzeit) {
			return null;
		}
		const amTag = parseZonedDateTime(`${dateKey} ${uhrzeit[1]}:${uhrzeit[2]}`);
		if (nichtVor && amTag < nichtVor) {
			return parseZonedDateTime(`${addDaysToDateKey(dateKey, 1)} ${uhrzeit[1]}:${uhrzeit[2]}`);
		}
		return amTag;
	} catch {
		return null;
	}
}

/** Uebernimmt alles, was die App aus dem Tourendetail braucht. */
export function applyTourDetailFields(
	tour: SBBUtilityTouren,
	dateKey: string,
	detail: TourenDetailRequest | null,
	jetzt: Date = new Date()
): void {
	if (!detail) {
		return;
	}

	tour.detailGeladenAm = jetzt;

	const aktuell = detail.tourdetailDTO;
	if (aktuell) {
		tour.schichtdauer = parseDurationToMinutes(aktuell.schichtdauer);
		tour.arbeitszeit = parseDurationToMinutes(aktuell.arbeitszeit);
		tour.bezahlteZeit = parseDurationToMinutes(aktuell.bezahlteZeit);
		tour.bezahltePause = parseDurationToMinutes(aktuell.bezahltePause);
		tour.initialStartTime = parseDetailZeitpunkt(aktuell.initialArbeitsbeginn, dateKey);
		tour.initialEndTime = parseDetailZeitpunkt(
			aktuell.initialArbeitsende,
			dateKey,
			tour.initialStartTime
		);
	}

	const ersetzt = detail.replacedTourdetailDTO;
	if (ersetzt && (ersetzt.tournummer || ersetzt.arbeitsbeginn)) {
		tour.originalTourNumber = ersetzt.tournummer || null;
		tour.originalStartTime = parseDetailZeitpunkt(ersetzt.arbeitsbeginn, dateKey);
		tour.originalEndTime = parseDetailZeitpunkt(
			ersetzt.arbeitsende,
			dateKey,
			tour.originalStartTime
		);
		tour.originalArbeitszeit = parseDurationToMinutes(ersetzt.arbeitszeit) ?? null;
	} else {
		tour.originalTourNumber = null;
		tour.originalStartTime = null;
		tour.originalEndTime = null;
		tour.originalArbeitszeit = null;
	}

	if (detail.zuteilungsbemerkung) {
		tour.aenderungKommentar = detail.zuteilungsbemerkung;
	}
}

/** Uebernimmt die gespeicherten Detailwerte, wenn das Detail nicht neu geladen wird. */
export function copyPersistedDetailFields(existing: PersistedTour, next: SBBUtilityTouren): void {
	next.schichtdauer = existing.schichtdauer ?? undefined;
	next.arbeitszeit = existing.arbeitszeit ?? undefined;
	next.bezahlteZeit = existing.bezahlteZeit ?? undefined;
	next.bezahltePause = existing.bezahltePause ?? undefined;
	next.aenderungKommentar = existing.aenderungKommentar ?? undefined;
	next.detailGeladenAm = existing.detailGeladenAm;
	next.initialStartTime = existing.initialStartTime;
	next.initialEndTime = existing.initialEndTime;
	next.originalTourNumber = existing.originalTourNumber;
	next.originalStartTime = existing.originalStartTime;
	next.originalEndTime = existing.originalEndTime;
	next.originalArbeitszeit = existing.originalArbeitszeit;
}

/**
 * Ob ein unveraendert publizierter Tag trotzdem neu geladen werden muss. Die
 * SBB rechnet Zuschlaege und Ersatzschichten nachtraeglich nach; ein einmal
 * geladenes Detail kann also veralten, auch wenn Tour und Zeiten gleich bleiben.
 */
export function mussDetailNeuLaden(
	existing: Pick<PersistedTour, 'detailGeladenAm' | 'endTime'>,
	jetzt: Date = new Date()
): boolean {
	const geladen = existing.detailGeladenAm;
	if (!geladen) {
		return true;
	}

	// Vor Schichtende geladen, Schicht inzwischen vorbei: einmal die
	// endgueltigen Werte holen.
	if (existing.endTime && geladen < existing.endTime && existing.endTime <= jetzt) {
		return true;
	}

	return jetzt.getTime() - geladen.getTime() > DETAIL_MAX_ALTER_MS;
}
