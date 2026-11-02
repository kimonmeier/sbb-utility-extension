import { describe, expect, it } from 'vitest';
import { SopreTourType } from '$background/api/types/sopretypes';
import { findeFehlendeTage, istLeererTag } from './fehlende-tage';

const tour = (dateKey: string) => ({
	dateKey,
	abkuerzung: SopreTourType.UNBEKANNT,
	tourNumber: 12
});
const ruhetag = (dateKey: string) => ({
	dateKey,
	abkuerzung: SopreTourType.RUHETAGE,
	tourNumber: null
});
const leer = (dateKey: string) => ({
	dateKey,
	abkuerzung: SopreTourType.UNBEKANNT,
	tourNumber: null
});

describe('istLeererTag', () => {
	it('erkennt Tage ohne Tournummer und ohne Kuerzel', () => {
		expect(istLeererTag(leer('2026-03-02'))).toBe(true);
		expect(istLeererTag({ dateKey: '2026-03-02', abkuerzung: null, tourNumber: null })).toBe(true);
	});

	it('wertet Touren und Kuerzel als belegt', () => {
		expect(istLeererTag(tour('2026-03-02'))).toBe(false);
		expect(istLeererTag(ruhetag('2026-03-02'))).toBe(false);
	});
});

describe('findeFehlendeTage', () => {
	it('findet nichts ohne erfasste Tage', () => {
		expect(findeFehlendeTage([])).toEqual([]);
		expect(findeFehlendeTage([leer('2026-03-02')])).toEqual([]);
	});

	it('meldet Luecken und leere Tage zwischen erstem und letztem Tag', () => {
		const tage = [
			tour('2026-03-01'),
			leer('2026-03-02'),
			ruhetag('2026-03-03'),
			tour('2026-03-06')
		];

		expect(findeFehlendeTage(tage)).toEqual(['2026-03-02', '2026-03-04', '2026-03-05']);
	});

	it('sucht nicht vor dem ersten und nach dem letzten belegten Tag', () => {
		const tage = [leer('2026-02-27'), tour('2026-03-01'), tour('2026-03-02'), leer('2026-03-03')];

		expect(findeFehlendeTage(tage)).toEqual([]);
	});

	it('kommt mit Monatswechseln zurecht', () => {
		expect(findeFehlendeTage([tour('2026-02-27'), tour('2026-03-02')])).toEqual([
			'2026-02-28',
			'2026-03-01'
		]);
	});
});
