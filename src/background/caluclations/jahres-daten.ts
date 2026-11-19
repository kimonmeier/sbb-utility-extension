import { and, eq, gte, lte } from 'drizzle-orm';
import { db } from '$background/db/db';
import { touren } from '$background/db/schema';
import { jahresGrenzen } from './date-helper';
import { ladeHochrechnungAlsTourRows } from './linie/store';
import type { TourRow } from './types';

/**
 * Fuehrt echte und hochgerechnete Tage zu einer Liste zusammen. Hochgerechnet
 * wird nur fuer Tage ohne echte Tour, ein Ueberschreiben kann es also nicht
 * geben; sortiert wird trotzdem, damit die Ferien- und Kuerzungsregeln die
 * Tage in der richtigen Reihenfolge sehen.
 */
function mergeTouren(echte: TourRow[], hochgerechnete: TourRow[]): TourRow[] {
	return [...echte, ...hochgerechnete].sort((a, b) => a.datum.getTime() - b.datum.getTime());
}

/** Alles, was die Berechnung fuer einen Mitarbeiter in einem Jahr braucht. */
export async function ladeJahresDaten(employeeId: string, jahr: number) {
	const { von, bis } = jahresGrenzen(jahr);
	const echte = await db
		.select()
		.from(touren)
		.where(and(eq(touren.employee, employeeId), gte(touren.datum, von), lte(touren.datum, bis)));
	const ferienanspruch = await db.query.employeeFerienanspruch.findFirst({
		where: (entry) => and(eq(entry.employee, employeeId), eq(entry.jahr, jahr))
	});

	// Die hochgerechneten Dezembertage zaehlen wie echte Touren mit.
	const hochgerechnet = await ladeHochrechnungAlsTourRows(employeeId, jahr);

	return {
		alleZeilen: mergeTouren(echte, hochgerechnet),
		hochgerechnet,
		ferienAnspruchInTagen: ferienanspruch?.ferienAnspruchInTagen ?? 0
	};
}
