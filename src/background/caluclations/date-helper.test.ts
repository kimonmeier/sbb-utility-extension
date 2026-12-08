import { describe, expect, it } from 'vitest';
import {
	jahreFuerSync,
	jahresGrenzen,
	jahrInZurich,
	parseZonedDateTime,
	toZonedDateKey
} from './date-helper';

describe('parseZonedDateTime', () => {
	it('liest ISO-Datum als lokale Mitternacht', () => {
		expect(parseZonedDateTime('2026-12-01').toISOString()).toBe('2026-11-30T23:00:00.000Z');
	});

	it('liest ISO-Datum mit Uhrzeit (Sommerzeit)', () => {
		expect(parseZonedDateTime('2026-07-01 05:30').toISOString()).toBe('2026-07-01T03:30:00.000Z');
	});

	it('liest lastEdit im SopreWEB-Format "TT.MM.JJ HH:mm"', () => {
		expect(parseZonedDateTime('04.01.26 10:30').toISOString()).toBe('2026-01-04T09:30:00.000Z');
	});

	it('liest Abwesenheitsdaten im Format "TT.MM.JJ"', () => {
		expect(parseZonedDateTime('30.11.26').toISOString()).toBe('2026-11-29T23:00:00.000Z');
	});

	it('liest vierstellige Jahre im Punktformat', () => {
		expect(parseZonedDateTime('08.12.2026').toISOString()).toBe('2026-12-07T23:00:00.000Z');
	});

	it('wirft bei unbekanntem Format', () => {
		expect(() => parseZonedDateTime('Dez 2026')).toThrow(/Unrecognized date\/time value/);
	});
});

describe('jahrInZurich', () => {
	it('nimmt das Jahr in Europe/Zurich, nicht in UTC', () => {
		// 23:30 UTC am 31.12. ist in Zuerich bereits Neujahr.
		expect(jahrInZurich(new Date('2026-12-31T23:30:00Z'))).toBe(2027);
	});
});

describe('jahresGrenzen', () => {
	it('umfasst den 1. Januar und den 31. Dezember als lokale Mitternacht', () => {
		const { von, bis } = jahresGrenzen(2027);
		expect(toZonedDateKey(von)).toBe('2027-01-01');
		expect(toZonedDateKey(bis)).toBe('2027-12-31');
	});
});

describe('jahreFuerSync', () => {
	it('holt unter dem Jahr nur das laufende Jahr', () => {
		expect(jahreFuerSync(new Date('2026-06-15T10:00:00Z'))).toEqual([2026]);
	});

	it('holt im Herbst das Folgejahr dazu', () => {
		expect(jahreFuerSync(new Date('2026-11-02T10:00:00Z'))).toEqual([2026, 2027]);
	});

	it('holt im Januar das Vorjahr dazu', () => {
		expect(jahreFuerSync(new Date('2027-01-10T10:00:00Z'))).toEqual([2026, 2027]);
	});

	it('wechselt das Jahr nach Zuercher Zeit', () => {
		expect(jahreFuerSync(new Date('2026-12-31T23:30:00Z'))).toEqual([2026, 2027]);
	});
});
