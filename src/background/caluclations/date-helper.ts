export function toDateString(timestampMs: number): string {
	return new Date(timestampMs).toISOString().slice(0, 10);
}

export function toUtcDayNumberFromDateKey(dateKey: string): number {
	return Math.floor(Date.parse(`${dateKey}T00:00:00Z`) / 86400000);
}

export function toDateKeyFromUtcDayNumber(dayNumber: number): string {
	return new Date(dayNumber * 86400000).toISOString().slice(0, 10);
}

export function countSaturdaysInYear(year: number): number {
	let count = 0;
	for (let month = 0; month < 12; month += 1) {
		const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
		for (let day = 1; day <= daysInMonth; day += 1) {
			const weekday = new Date(Date.UTC(year, month, day)).getUTCDay();
			if (weekday === 6) {
				count += 1;
			}
		}
	}

	return count;
}

export function coundDaysinYear(year: number): number {
	const start = new Date(Date.UTC(year, 0, 1));
	const end = new Date(Date.UTC(year + 1, 0, 1));
	const diffInMs = end.getTime() - start.getTime();
	return diffInMs / (1000 * 60 * 60 * 24);
}

export const TIME_ZONE = 'Europe/Zurich';

export function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit'
	}).formatToParts(date);

	const lookup: Record<string, string> = {};
	for (const part of parts) {
		lookup[part.type] = part.value;
	}

	const asUtc = Date.UTC(
		Number(lookup.year),
		Number(lookup.month) - 1,
		Number(lookup.day),
		Number(lookup.hour),
		Number(lookup.minute),
		Number(lookup.second)
	);

	return (asUtc - date.getTime()) / 60_000;
}

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
/** SopreWEB liefert z.B. `lastEdit` als "04.01.26 10:30" und Abwesenheiten als "30.11.26". */
const DOTTED_DATE_TIME = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

/** Zerlegt den Wert in [Jahr, Monat, Tag, Stunde?, Minute?, Sekunde?]. */
function splitDateTime(value: string): (string | undefined)[] | null {
	const iso = value.match(ISO_DATE_TIME);
	if (iso) {
		return iso.slice(1);
	}

	const dotted = value.match(DOTTED_DATE_TIME);
	if (dotted) {
		const [, day, month, year, ...time] = dotted;
		const fullYear = year.length === 2 ? `20${year}` : year;
		return [fullYear, month, day, ...time];
	}

	return null;
}

/**
 * Wandelt ein Datum bzw. eine Datumszeit aus der SBB-API in den Zeitpunkt um,
 * den sie in Europe/Zurich bezeichnet. Ein reines Datum wird damit zur lokalen
 * Mitternacht -- und genau so liegen die Touren in der Datenbank.
 *
 * Akzeptiert "YYYY-MM-DD[ HH:mm[:ss]]" und "DD.MM.YY[YY][ HH:mm[:ss]]".
 */
export function parseZonedDateTime(value: string): Date {
	const parts = splitDateTime(value.trim());
	if (!parts) {
		throw new Error(`Unrecognized date/time value from SBB API: "${value}"`);
	}

	const [year, month, day, hour, minute, second] = parts;
	const utcGuess = Date.UTC(
		Number(year),
		Number(month) - 1,
		Number(day),
		hour ? Number(hour) : 0,
		minute ? Number(minute) : 0,
		second ? Number(second) : 0
	);

	const offsetMinutes = getTimeZoneOffsetMinutes(new Date(utcGuess), TIME_ZONE);
	return new Date(utcGuess - offsetMinutes * 60_000);
}

/**
 * Der Kalendertag, auf den ein Zeitpunkt in Europe/Zurich faellt, als
 * "YYYY-MM-DD". Notwendig, weil die Touren als lokale Mitternacht gespeichert
 * sind: im Sommer liegt die zwei Stunden vor UTC-Mitternacht, `toISOString`
 * wuerde also den Vortag liefern.
 */
export function toZonedDateKey(date: Date): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(date);
}

export function addDaysToDateKey(dateKey: string, days: number): string {
	const [year, month, day] = dateKey.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** 0 = Sonntag .. 6 = Samstag, bezogen auf den Kalendertag in Europe/Zurich. */
export function weekdayOfDateKey(dateKey: string): number {
	return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

/** Ganze Tage zwischen zwei Kalendertagen, unabhaengig von Zeitzone und DST. */
export function daysBetweenDateKeys(from: string, to: string): number {
	return toUtcDayNumberFromDateKey(to) - toUtcDayNumberFromDateKey(from);
}

/** Anfang und Ende eines Kalenderjahres als Zeitpunkte in Europe/Zurich. */
export function jahresGrenzen(jahr: number): { von: Date; bis: Date } {
	return { von: parseZonedDateTime(`${jahr}-01-01`), bis: parseZonedDateTime(`${jahr}-12-31`) };
}

/** Das Kalenderjahr, in dem ein Zeitpunkt in Europe/Zurich liegt. */
export function jahrInZurich(date: Date = new Date()): number {
	return Number(toZonedDateKey(date).slice(0, 4));
}

/** Ab diesem Monat (1-basiert) wird das Folgejahr mitsynchronisiert. */
const FOLGEJAHR_AB_MONAT = 10;
/** Bis und mit diesem Monat (1-basiert) wird das Vorjahr mitsynchronisiert. */
const VORJAHR_BIS_MONAT = 1;

/**
 * Die Jahre, die ein Sync von der SBB holt. Rund um den Jahreswechsel reicht
 * das laufende Jahr nicht: im Herbst publiziert die SBB bereits Touren fuer das
 * Folgejahr, und im Januar kommen noch Korrekturen fuer den Dezember herein.
 */
export function jahreFuerSync(date: Date = new Date()): number[] {
	const dateKey = toZonedDateKey(date);
	const jahr = Number(dateKey.slice(0, 4));
	const monat = Number(dateKey.slice(5, 7));

	const jahre = [jahr];
	if (monat <= VORJAHR_BIS_MONAT) {
		jahre.unshift(jahr - 1);
	}
	if (monat >= FOLGEJAHR_AB_MONAT) {
		jahre.push(jahr + 1);
	}
	return jahre;
}
