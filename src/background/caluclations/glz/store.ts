import { and, eq } from 'drizzle-orm';
import { db } from '$background/db/db';
import { glzSoll, glzUebertrag } from '$background/db/schema';
import { collectFerienChargeTargets } from '$background/caluclations/holiday-schedule';
import { collectKuerzungenChargeTargets } from '$background/caluclations/kuerzungen-helper';
import { ladeJahresDaten } from '$background/caluclations/jahres-daten';
import { berechneGlz, type GlzErgebnis } from './glz';

export interface GlzEingaben {
	/** 12 Eintraege in Minuten, null = nicht erfasst */
	sollProMonat: (number | null)[];
	uebertragMinuten: number | null;
}

export async function ladeGlzEingaben(employeeId: string, jahr: number): Promise<GlzEingaben> {
	const sollRows = await db.query.glzSoll.findMany({
		where: and(eq(glzSoll.employee, employeeId), eq(glzSoll.jahr, jahr))
	});
	const uebertrag = await db.query.glzUebertrag.findFirst({
		where: and(eq(glzUebertrag.employee, employeeId), eq(glzUebertrag.jahr, jahr))
	});

	const sollProMonat = Array<number | null>(12).fill(null);
	for (const row of sollRows) {
		sollProMonat[row.monat - 1] = row.sollMinuten;
	}

	return { sollProMonat, uebertragMinuten: uebertrag?.uebertragMinuten ?? null };
}

/** Ersetzt die Eingaben eines Jahres komplett; null loescht den Eintrag. */
export async function speichereGlzEingaben(
	employeeId: string,
	jahr: number,
	eingaben: GlzEingaben
): Promise<void> {
	await db.delete(glzSoll).where(and(eq(glzSoll.employee, employeeId), eq(glzSoll.jahr, jahr)));

	const sollRows = eingaben.sollProMonat.flatMap((sollMinuten, index) =>
		sollMinuten === null ? [] : [{ employee: employeeId, jahr, monat: index + 1, sollMinuten }]
	);
	if (sollRows.length > 0) {
		await db.insert(glzSoll).values(sollRows);
	}

	if (eingaben.uebertragMinuten === null) {
		await db
			.delete(glzUebertrag)
			.where(and(eq(glzUebertrag.employee, employeeId), eq(glzUebertrag.jahr, jahr)));
		return;
	}

	await db
		.insert(glzUebertrag)
		.values({ employee: employeeId, jahr, uebertragMinuten: eingaben.uebertragMinuten })
		.onConflictDoUpdate({
			target: [glzUebertrag.employee, glzUebertrag.jahr],
			set: { uebertragMinuten: eingaben.uebertragMinuten }
		});
}

export async function berechneGlzFuerJahr(employeeId: string, jahr: number): Promise<GlzErgebnis> {
	const { alleZeilen, hochgerechnet, ferienAnspruchInTagen } = await ladeJahresDaten(
		employeeId,
		jahr
	);
	const eingaben = await ladeGlzEingaben(employeeId, jahr);

	return berechneGlz(
		alleZeilen,
		{
			ferienChargeTargets: collectFerienChargeTargets(alleZeilen),
			kuerzungenChargeTargets: collectKuerzungenChargeTargets(
				alleZeilen,
				jahr,
				ferienAnspruchInTagen
			),
			hochgerechnet: new Set(hochgerechnet.map((tour) => tour.datum.getTime()))
		},
		eingaben.sollProMonat,
		eingaben.uebertragMinuten ?? 0
	);
}

/**
 * Vorschlag fuer den Uebertrag: der berechnete Endsaldo des Vorjahres. Ohne
 * erfasstes Soll im Vorjahr waere das nur das Ist und damit unbrauchbar.
 */
export async function vorschlagUebertrag(employeeId: string, jahr: number): Promise<number | null> {
	const vorjahr = await berechneGlzFuerJahr(employeeId, jahr - 1);
	return vorjahr.monateOhneSoll.length === 12 ? null : vorjahr.endsaldoMinuten;
}
