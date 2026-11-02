import { describe, expect, it } from 'vitest';
import { jahreFuerSync, jahresGrenzen, jahrInZurich, toZonedDateKey } from './date-helper';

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
