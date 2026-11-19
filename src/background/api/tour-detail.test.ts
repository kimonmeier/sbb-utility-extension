import { describe, expect, it } from 'vitest';
import type { SBBUtilityTouren } from '$background/db/schema';
import { parseZonedDateTime, toZonedDateKey } from '$background/caluclations/date-helper';
import type { TourenDetailRequest } from './types/sopretypes';
import { applyTourDetailFields, mussDetailNeuLaden, parseDetailZeitpunkt } from './tour-detail';

const zeit = (dateKey: string, hhmm: string) => parseZonedDateTime(`${dateKey} ${hhmm}`);

describe('parseDetailZeitpunkt', () => {
	it('liest eine reine Uhrzeit am Tag der Tour', () => {
		expect(parseDetailZeitpunkt('14:41', '2026-01-22')).toEqual(zeit('2026-01-22', '14:41'));
	});

	it('legt eine Uhrzeit vor dem Beginn auf den Folgetag', () => {
		const beginn = zeit('2026-01-30', '19:08');
		const ende = parseDetailZeitpunkt('02:05', '2026-01-30', beginn);
		expect(ende).toEqual(zeit('2026-01-31', '02:05'));
	});

	it('liest volle Datumszeiten mit und ohne Zeitzone', () => {
		expect(parseDetailZeitpunkt('2026-01-22T21:35:00', '2026-01-22')).toEqual(
			zeit('2026-01-22', '21:35')
		);
		expect(parseDetailZeitpunkt('2026-01-22T20:35:00Z', '2026-01-22')).toEqual(
			zeit('2026-01-22', '21:35')
		);
	});

	it('gibt fuer Leeres oder Unlesbares null', () => {
		expect(parseDetailZeitpunkt('', '2026-01-22')).toBeNull();
		expect(parseDetailZeitpunkt('bald', '2026-01-22')).toBeNull();
	});
});

describe('applyTourDetailFields', () => {
	const detail = (replaced: Partial<TourenDetailRequest['replacedTourdetailDTO']> | null) =>
		({
			zuteilungsbemerkung: '',
			tourdetailDTO: {
				schichtdauer: '07:25',
				arbeitszeit: '07:25',
				bezahlteZeit: '07:38',
				bezahltePause: '00:00',
				initialArbeitsbeginn: '14:41',
				initialArbeitsende: '22:06'
			},
			replacedTourdetailDTO: replaced
		}) as unknown as TourenDetailRequest;

	it('uebernimmt die ersetzte Schicht', () => {
		const tour = {} as SBBUtilityTouren;
		applyTourDetailFields(
			tour,
			'2026-01-22',
			detail({
				tournummer: '9701',
				arbeitsbeginn: '13:00',
				arbeitsende: '21:35',
				arbeitszeit: '06:59'
			})
		);
		expect(tour.bezahlteZeit).toBe(458);
		expect(tour.originalTourNumber).toBe('9701');
		expect(toZonedDateKey(tour.originalEndTime!)).toBe('2026-01-22');
		expect(tour.originalEndTime).toEqual(zeit('2026-01-22', '21:35'));
		expect(tour.originalArbeitszeit).toBe(419);
		expect(tour.initialEndTime).toEqual(zeit('2026-01-22', '22:06'));
	});

	it('leert die Originalschicht, wenn nichts ersetzt wurde', () => {
		const tour = { originalTourNumber: 'alt' } as SBBUtilityTouren;
		applyTourDetailFields(tour, '2026-01-22', detail(null));
		expect(tour.originalTourNumber).toBeNull();
		expect(tour.originalArbeitszeit).toBeNull();
	});
});

describe('mussDetailNeuLaden', () => {
	const jetzt = new Date('2026-03-01T12:00:00Z');

	it('laedt nie geladene Details', () => {
		expect(mussDetailNeuLaden({ detailGeladenAm: null, endTime: null }, jetzt)).toBe(true);
	});

	it('laedt einmal nach Schichtende neu', () => {
		const endTime = new Date('2026-02-28T20:00:00Z');
		expect(
			mussDetailNeuLaden({ detailGeladenAm: new Date('2026-02-27T08:00:00Z'), endTime }, jetzt)
		).toBe(true);
		expect(
			mussDetailNeuLaden({ detailGeladenAm: new Date('2026-02-28T21:00:00Z'), endTime }, jetzt)
		).toBe(false);
	});

	it('laedt Details neu, die aelter als 30 Tage sind', () => {
		const endTime = new Date('2026-01-10T20:00:00Z');
		expect(
			mussDetailNeuLaden({ detailGeladenAm: new Date('2026-01-11T08:00:00Z'), endTime }, jetzt)
		).toBe(true);
	});

	it('laesst kuenftige, frische Details in Ruhe', () => {
		const endTime = new Date('2026-03-10T20:00:00Z');
		expect(
			mussDetailNeuLaden({ detailGeladenAm: new Date('2026-02-28T08:00:00Z'), endTime }, jetzt)
		).toBe(false);
	});
});
