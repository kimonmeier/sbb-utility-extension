import { and, eq, gte, lte } from 'drizzle-orm';
import { db } from '$background/db/db';
import {
	glzSoll,
	glzUebertrag,
	sapZeitnachweisMonat,
	sapZeitnachweisTag
} from '$background/db/schema';
import { collectFerienChargeTargets } from '$background/caluclations/holiday-schedule';
import { collectKuerzungenChargeTargets } from '$background/caluclations/kuerzungen-helper';
import { ladeJahresDaten } from '$background/caluclations/jahres-daten';
import { berechneGlz, type GlzErgebnis, type SapTag } from './glz';
import type { ZeitnachweisMonat } from './zeitnachweis';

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
	const sap = await ladeSapZeitnachweis(employeeId, jahr);

	const ergebnis = berechneGlz(
		alleZeilen,
		{
			ferienChargeTargets: collectFerienChargeTargets(alleZeilen),
			kuerzungenChargeTargets: collectKuerzungenChargeTargets(
				alleZeilen,
				jahr,
				ferienAnspruchInTagen
			),
			hochgerechnet: new Set(hochgerechnet.map((tour) => tour.datum.getTime())),
			sapTage: sap.tage
		},
		eingaben.sollProMonat,
		eingaben.uebertragMinuten ?? 0
	);

	return {
		...ergebnis,
		monate: ergebnis.monate.map((monat) => ({
			...monat,
			sapSaldoMinuten: sap.saldoProMonat.get(monat.monat) ?? null
		}))
	};
}

async function ladeSapZeitnachweis(
	employeeId: string,
	jahr: number
): Promise<{ tage: Map<string, SapTag>; saldoProMonat: Map<number, number | null> }> {
	const tage = await db.query.sapZeitnachweisTag.findMany({
		where: and(
			eq(sapZeitnachweisTag.employee, employeeId),
			gte(sapZeitnachweisTag.datum, `${jahr}-01-01`),
			lte(sapZeitnachweisTag.datum, `${jahr}-12-31`)
		)
	});
	const monate = await db.query.sapZeitnachweisMonat.findMany({
		where: and(eq(sapZeitnachweisMonat.employee, employeeId), eq(sapZeitnachweisMonat.jahr, jahr))
	});

	return {
		tage: new Map(
			tage.map((tag) => [
				tag.datum,
				{ totalMinuten: tag.totalMinuten, ueberzeitMinuten: tag.ueberzeitMinuten }
			])
		),
		saldoProMonat: new Map(monate.map((monat) => [monat.monat, monat.saldoGesamtMinuten]))
	};
}

export interface ImportierterMonat {
	jahr: number;
	monat: number;
	tage: number;
	saldoGesamtMinuten: number | null;
	importiertAm: Date;
}

export async function ladeImportierteMonate(employeeId: string): Promise<ImportierterMonat[]> {
	const monate = await db.query.sapZeitnachweisMonat.findMany({
		where: eq(sapZeitnachweisMonat.employee, employeeId)
	});
	const tage = await db.query.sapZeitnachweisTag.findMany({
		where: eq(sapZeitnachweisTag.employee, employeeId),
		columns: { datum: true }
	});

	return monate
		.map((monat) => {
			const praefix = `${monat.jahr}-${String(monat.monat).padStart(2, '0')}-`;
			return {
				jahr: monat.jahr,
				monat: monat.monat,
				tage: tage.filter((tag) => tag.datum.startsWith(praefix)).length,
				saldoGesamtMinuten: monat.saldoGesamtMinuten,
				importiertAm: monat.importiertAm
			};
		})
		.sort((a, b) => b.jahr - a.jahr || b.monat - a.monat);
}

/**
 * Spielt SAP-Zeitnachweise ein. Ein Monat wird dabei komplett ersetzt; das
 * Monatssoll und (im Januar) der Uebertrag aus dem Vorjahr kommen aus SAP,
 * damit die eigene Rechnung auf denselben Zahlen aufbaut.
 */
export async function importiereZeitnachweis(
	employeeId: string,
	monate: ZeitnachweisMonat[]
): Promise<void> {
	for (const monat of monate) {
		const praefix = `${monat.jahr}-${String(monat.monat).padStart(2, '0')}`;
		await db
			.delete(sapZeitnachweisTag)
			.where(
				and(
					eq(sapZeitnachweisTag.employee, employeeId),
					gte(sapZeitnachweisTag.datum, `${praefix}-01`),
					lte(sapZeitnachweisTag.datum, `${praefix}-31`)
				)
			);
		if (monat.tage.length > 0) {
			await db
				.insert(sapZeitnachweisTag)
				.values(
					monat.tage.map(({ dateKey, ...tag }) => ({
						employee: employeeId,
						datum: dateKey,
						...tag
					}))
				);
		}

		const summe = {
			sollMinuten: monat.sollMinuten,
			istMinuten: monat.istMinuten,
			vorperiodeMinuten: monat.vorperiodeMinuten,
			saldoMonatMinuten: monat.saldoMonatMinuten,
			saldoGesamtMinuten: monat.saldoGesamtMinuten,
			importiertAm: new Date()
		};
		await db
			.insert(sapZeitnachweisMonat)
			.values({ employee: employeeId, jahr: monat.jahr, monat: monat.monat, ...summe })
			.onConflictDoUpdate({
				target: [
					sapZeitnachweisMonat.employee,
					sapZeitnachweisMonat.jahr,
					sapZeitnachweisMonat.monat
				],
				set: summe
			});

		if (monat.sollMinuten !== null) {
			await db
				.insert(glzSoll)
				.values({
					employee: employeeId,
					jahr: monat.jahr,
					monat: monat.monat,
					sollMinuten: monat.sollMinuten
				})
				.onConflictDoUpdate({
					target: [glzSoll.employee, glzSoll.jahr, glzSoll.monat],
					set: { sollMinuten: monat.sollMinuten }
				});
		}

		if (monat.monat === 1 && monat.vorperiodeMinuten !== null) {
			await db
				.insert(glzUebertrag)
				.values({
					employee: employeeId,
					jahr: monat.jahr,
					uebertragMinuten: monat.vorperiodeMinuten
				})
				.onConflictDoUpdate({
					target: [glzUebertrag.employee, glzUebertrag.jahr],
					set: { uebertragMinuten: monat.vorperiodeMinuten }
				});
		}
	}
}

export async function loescheZeitnachweis(
	employeeId: string,
	jahr: number,
	monat: number
): Promise<void> {
	const praefix = `${jahr}-${String(monat).padStart(2, '0')}`;
	await db
		.delete(sapZeitnachweisTag)
		.where(
			and(
				eq(sapZeitnachweisTag.employee, employeeId),
				gte(sapZeitnachweisTag.datum, `${praefix}-01`),
				lte(sapZeitnachweisTag.datum, `${praefix}-31`)
			)
		);
	await db
		.delete(sapZeitnachweisMonat)
		.where(
			and(
				eq(sapZeitnachweisMonat.employee, employeeId),
				eq(sapZeitnachweisMonat.jahr, jahr),
				eq(sapZeitnachweisMonat.monat, monat)
			)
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
