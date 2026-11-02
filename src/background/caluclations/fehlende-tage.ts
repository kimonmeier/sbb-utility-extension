import { SopreTourType } from '$background/api/types/sopretypes';
import { addDaysToDateKey } from './date-helper';

export interface ErfassterTag {
	dateKey: string;
	abkuerzung: string | null;
	tourNumber: number | null;
}

/**
 * Ein Tag ohne verwertbaren Inhalt: der Sync hat ihn zwar gespeichert, aber
 * weder eine Tournummer noch ein Kuerzel bekommen ("Keine Tour vorhanden").
 */
export function istLeererTag(tag: ErfassterTag): boolean {
	return (
		tag.tourNumber === null &&
		(tag.abkuerzung === null || tag.abkuerzung === SopreTourType.UNBEKANNT)
	);
}

/**
 * Sucht zwischen dem ersten und dem letzten erfassten Tag die Luecken. Davor
 * und danach wird nicht gesucht: dort fehlen die Tage nicht, sie sind schlicht
 * noch nicht publiziert (danach greift die Hochrechnung).
 *
 * Gemeldet werden nur Tage vor `heute`. Eine Luecke in der Zukunft zaehlt als
 * Arbeitstag; die Berechnung belastet ohnehin nur RT, CT, Ferien und
 * Abwesenheiten, ein leerer Tag aendert also nichts an den Konten.
 */
export function findeFehlendeTage(tage: ErfassterTag[], heute: string): string[] {
	const relevante = tage.filter((tag) => !istLeererTag(tag));
	if (relevante.length === 0) {
		return [];
	}

	const belegt = new Set(relevante.map((tag) => tag.dateKey));
	const sortiert = [...belegt].sort();
	const erster = sortiert[0];
	const letzter = sortiert[sortiert.length - 1];

	const fehlend: string[] = [];
	for (
		let dateKey = erster;
		dateKey <= letzter && dateKey < heute;
		dateKey = addDaysToDateKey(dateKey, 1)
	) {
		if (!belegt.has(dateKey)) {
			fehlend.push(dateKey);
		}
	}

	return fehlend;
}
