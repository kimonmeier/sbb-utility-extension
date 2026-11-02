import { and, eq, gte, lte } from 'drizzle-orm';
import { db } from './db';
import { touren } from './schema';
import { SopreTourType } from '$background/api/types/sopretypes';
import {
	jahresGrenzen,
	jahrInZurich,
	parseZonedDateTime,
	toZonedDateKey
} from '$background/caluclations/date-helper';
import { findeFehlendeTage } from '$background/caluclations/fehlende-tage';
import {
	erzeugeHochrechnung,
	ladePlanVorschlaege,
	type PlanVorschlag
} from '$background/caluclations/linie/store';

export interface FehlenderTag {
	dateKey: string;
	vorschlag: PlanVorschlag | null;
}

export interface ManuellerTag {
	id: string;
	dateKey: string;
	abkuerzung: SopreTourType | null;
	tourNumber: number | null;
}

/**
 * Luecken im Tourenablauf eines Jahres (z. B. Touren, die nachtraeglich aus dem
 * SopreWEB verschwunden sind) und die bereits von Hand nachgetragenen Tage.
 */
export async function ladeFehlendeUndManuelleTage(
	employeeId: string,
	jahr: number
): Promise<{ fehlend: FehlenderTag[]; manuell: ManuellerTag[] }> {
	const { von, bis } = jahresGrenzen(jahr);
	const rows = await db
		.select()
		.from(touren)
		.where(and(eq(touren.employee, employeeId), gte(touren.datum, von), lte(touren.datum, bis)));

	const fehlendeKeys = findeFehlendeTage(
		rows.map((row) => ({
			dateKey: toZonedDateKey(row.datum),
			abkuerzung: row.abkuerzung,
			tourNumber: row.tourNumber
		})),
		toZonedDateKey(new Date())
	);
	const vorschlaege = await ladePlanVorschlaege(employeeId, jahr, fehlendeKeys);

	const manuell = rows
		.filter((row) => row.quelle === 'MANUAL')
		.map((row) => ({
			id: row.id,
			dateKey: toZonedDateKey(row.datum),
			abkuerzung: row.abkuerzung,
			tourNumber: row.tourNumber
		}))
		.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

	return {
		fehlend: fehlendeKeys.map((dateKey) => ({
			dateKey,
			vorschlag: vorschlaege.get(dateKey) ?? null
		})),
		manuell
	};
}

/**
 * Traegt einen Tag von Hand ein. Ein vom Sync gespeicherter leerer Tag wird
 * dabei komplett ersetzt; danach ueberschreibt ihn der Sync nicht mehr.
 */
export async function speichereManuellenTag(tag: {
	employeeId: string;
	dateKey: string;
	abkuerzung: SopreTourType | null;
	tourNumber: number | null;
}): Promise<void> {
	const werte = {
		// Eine Tour traegt wie beim Sync kein eigenes Kuerzel.
		abkuerzung: tag.tourNumber !== null ? SopreTourType.UNBEKANNT : tag.abkuerzung,
		tourNumber: tag.tourNumber,
		tourSuffix: null,
		aenderungKommentar: null,
		schichtdauer: null,
		arbeitszeit: null,
		bezahlteZeit: null,
		bezahltePause: null,
		depot: null,
		lastEdited: new Date(),
		startTime: null,
		endTime: null,
		quelle: 'MANUAL' as const
	};

	await db
		.insert(touren)
		.values({ employee: tag.employeeId, datum: parseZonedDateTime(tag.dateKey), ...werte })
		.onConflictDoUpdate({ target: [touren.employee, touren.datum], set: werte });

	// Ein neuer letzter Tag verschiebt den Beginn der Hochrechnung.
	await erzeugeHochrechnung(tag.employeeId, Number(tag.dateKey.slice(0, 4)));
}

/** Entfernt einen von Hand eingetragenen Tag; beim naechsten Sync gilt wieder die SBB. */
export async function loescheManuellenTag(id: string): Promise<void> {
	const row = await db.query.touren.findFirst({
		where: and(eq(touren.id, id), eq(touren.quelle, 'MANUAL'))
	});
	if (!row) {
		return;
	}

	await db.delete(touren).where(eq(touren.id, id));
	await erzeugeHochrechnung(row.employee, jahrInZurich(row.datum));
}
