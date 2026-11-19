import { describe, expect, it } from 'vitest';
import { SopreTourType } from '$background/api/types/sopretypes';
import { parseZonedDateTime } from '$background/caluclations/date-helper';
import type { TourRow } from '$background/caluclations/types';
import { berechneGlz, GLZ_TAGESZEIT_MINUTEN, glzFuerTag, type GlzKontext } from './glz';

function tour(dateKey: string, felder: Partial<TourRow>): TourRow {
	return {
		abkuerzung: null,
		tourNumber: null,
		bezahlteZeit: null,
		...felder,
		datum: parseZonedDateTime(dateKey)
	} as TourRow;
}

function kontext(felder: Partial<GlzKontext> = {}): GlzKontext {
	return {
		ferienChargeTargets: new Map(),
		kuerzungenChargeTargets: new Map(),
		hochgerechnet: new Set(),
		...felder
	};
}

describe('glzFuerTag', () => {
	it('nimmt bei einer Tour die bezahlte Zeit', () => {
		const tag = glzFuerTag(tour('2026-03-02', { tourNumber: 101, bezahlteZeit: 510 }), kontext());
		expect(tag).toEqual({ dateKey: '2026-03-02', minuten: 510, quelle: 'bezahlt' });
	});

	it('schaetzt 8.2 h, wenn das Tourendetail fehlt', () => {
		const tag = glzFuerTag(tour('2026-03-02', { tourNumber: 101 }), kontext());
		expect(tag.minuten).toBe(GLZ_TAGESZEIT_MINUTEN);
		expect(tag.quelle).toBe('geschaetzt');
	});

	it('nimmt bei Reserve die bezahlte Zeit und sonst 8.2 h', () => {
		const mitZeit = tour('2026-03-02', { abkuerzung: SopreTourType.RESERVE, bezahlteZeit: 480 });
		const ohneZeit = tour('2026-03-03', { abkuerzung: SopreTourType.RESERVE_FRÜH });
		expect(glzFuerTag(mitZeit, kontext()).minuten).toBe(480);
		expect(glzFuerTag(ohneZeit, kontext())).toMatchObject({
			minuten: GLZ_TAGESZEIT_MINUTEN,
			quelle: 'geschaetzt'
		});
	});

	it('schaetzt hochgerechnete Tage immer mit 8.2 h', () => {
		const hochgerechnet = tour('2026-12-10', { tourNumber: 101 });
		const tag = glzFuerTag(
			hochgerechnet,
			kontext({ hochgerechnet: new Set([hochgerechnet.datum.getTime()]) })
		);
		expect(tag).toMatchObject({ minuten: GLZ_TAGESZEIT_MINUTEN, quelle: 'geschaetzt' });
	});

	it.each([
		SopreTourType.RUHETAGE,
		SopreTourType.RUHETAG_VERLANGT,
		SopreTourType.KOMPENSATIONSTAG_TAUSCH,
		SopreTourType.UNBEZAHLTER_URLAUB
	])('gibt fuer %s keine Zeit', (abkuerzung) => {
		expect(glzFuerTag(tour('2026-03-02', { abkuerzung }), kontext()).minuten).toBe(0);
	});

	it('gibt fuer Krankheit 8.2 h, ausser der Tag wird als RT/CT gekuerzt', () => {
		const normal = tour('2026-03-02', { abkuerzung: SopreTourType.KRANK });
		const gekuerzt = tour('2026-03-03', { abkuerzung: SopreTourType.BERUFSUNFALL });
		const ctx = kontext({ kuerzungenChargeTargets: new Map([[gekuerzt.datum.getTime(), '9047']]) });
		expect(glzFuerTag(normal, ctx)).toMatchObject({
			minuten: GLZ_TAGESZEIT_MINUTEN,
			quelle: 'pauschal'
		});
		expect(glzFuerTag(gekuerzt, ctx).minuten).toBe(0);
	});

	it('gibt fuer Ferien nur an den Arbeitstagen des Blocks 8.2 h', () => {
		const arbeitstag = tour('2026-07-06', { abkuerzung: SopreTourType.FERIEN });
		const ruhetag = tour('2026-07-05', { abkuerzung: SopreTourType.FERIEN });
		const ctx = kontext({
			ferienChargeTargets: new Map([
				[arbeitstag.datum.getTime(), '9040'],
				[ruhetag.datum.getTime(), '9047']
			])
		});
		expect(glzFuerTag(arbeitstag, ctx).minuten).toBe(GLZ_TAGESZEIT_MINUTEN);
		expect(glzFuerTag(ruhetag, ctx).minuten).toBe(0);
	});

	it('gibt fuer einen Wohnungswechsel 8.2 h', () => {
		const tag = glzFuerTag(
			tour('2026-03-02', { abkuerzung: SopreTourType.WOHNUNGSWECHSEL }),
			kontext()
		);
		expect(tag.minuten).toBe(GLZ_TAGESZEIT_MINUTEN);
	});
});

describe('berechneGlz', () => {
	const soll = Array<number | null>(12).fill(null);

	it('summiert Ist minus Soll pro Monat ab dem Uebertrag', () => {
		const touren = [
			tour('2026-01-05', { tourNumber: 1, bezahlteZeit: 600 }),
			tour('2026-01-06', { tourNumber: 2, bezahlteZeit: 600 }),
			tour('2026-02-02', { tourNumber: 3, bezahlteZeit: 300 })
		];
		const sollMitWerten = [1000, 500, ...soll.slice(2)];

		const ergebnis = berechneGlz(touren, kontext(), sollMitWerten, 60);

		expect(ergebnis.monate[0]).toMatchObject({ istMinuten: 1200, saldoMinuten: 260 });
		expect(ergebnis.monate[1]).toMatchObject({ istMinuten: 300, saldoMinuten: 60 });
		expect(ergebnis.endsaldoMinuten).toBe(60);
	});

	it('laesst Monate ohne Soll aus dem Saldo weg und meldet sie', () => {
		const touren = [tour('2026-03-02', { tourNumber: 1, bezahlteZeit: 600 })];

		const ergebnis = berechneGlz(touren, kontext(), soll, 0);

		expect(ergebnis.endsaldoMinuten).toBe(0);
		expect(ergebnis.monateOhneSoll).toHaveLength(12);
		expect(ergebnis.monate[2].istMinuten).toBe(600);
	});

	it('weist geschaetzte Minuten pro Monat aus', () => {
		const touren = [tour('2026-04-01', { tourNumber: 1 })];
		const ergebnis = berechneGlz(touren, kontext(), soll, 0);
		expect(ergebnis.monate[3].geschaetztMinuten).toBe(GLZ_TAGESZEIT_MINUTEN);
	});
});
