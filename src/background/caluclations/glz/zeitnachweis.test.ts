import { describe, expect, it } from 'vitest';
import { parseZeitnachweis, stundenZuMinuten } from './zeitnachweis';

// Gekuerzter Auszug, so wie pdf.js die Zeilen der Reportausgabe liefert.
const REPORT = `19.11.26, 20:17 Reportausgabe
Zeitnachweisliste
Mitarbeiter: 00012345 Muster Max
Auswertungszeitraum 01.01.2026 bis 31.01.2026
Tag Text Beginn Ende erf. Ist NaDst1 NaDst2 Pausz Total Überz1 Überz2 NaDst3 Pikett RT CT
01 Ruhetag 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 1
arbeitsfrei
Wochen-Summation 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 3 1
06 Dif. Urspr.Arbeitssc 0.17
04:42 09:04 4.37
Arbeitsunterbrechung 09:04 09:27 0.38
12:21 12:28 0.12 7.93 0.13 0.00 0.00 8.06 0.00 0.00 0.00 0.00
Nachtdienst 1 ZF+10% 1.30
22 Dif. Urspr.Arbeitssc 0.08
14:41 17:48 3.12
Überzeit 1 21:35 22:06 0.52 6.98 0.00 0.21 0.00 7.19 0.52 0.00 0.00 0.00
Nachtdienst 2 2.10
5 Krankheit 8.20 0.00 0.00 0.00 8.20- 0.00 0.00 0.00 0.00 1 1
about:blank 1/3
Summenübersicht
Überzeit 1 0.85 0.00
Vorperiode 0.00 Sollzeit 180.40 180.40
Aktueller Monat 33.53- Istzeit 146.87 146.87
Gesamt 33.53- 33.53- Kürzung Istzeit 0.00 0.00
Mitarbeiter: 00012345 Muster Max
Auswertungszeitraum 01.02.2026 bis 28.02.2026
01 So 17:20 17:30 0.17
22:08 00:59 2.85 7.03 0.39 0.34 0.00 7.76 0.00 0.00 0.00 0.00
Vorperiode 33.53- Sollzeit 155.80 336.20
Aktueller Monat 6.90 Istzeit 162.70 309.57
Gesamt 26.63- 26.63- Kürzung Istzeit 0.00 0.00`.split('\n');

describe('stundenZuMinuten', () => {
	it('liest Dezimalstunden mit nachgestelltem Minus', () => {
		expect(stundenZuMinuten('7.19')).toBe(431);
		expect(stundenZuMinuten('33.53-')).toBe(-2012);
	});
});

describe('parseZeitnachweis', () => {
	const [januar, februar] = parseZeitnachweis(REPORT);

	it('trennt die Monate und liest den Kopf', () => {
		expect(januar).toMatchObject({
			jahr: 2026,
			monat: 1,
			personalnummer: '00012345',
			name: 'Muster Max'
		});
		expect(februar).toMatchObject({ jahr: 2026, monat: 2 });
	});

	it('liest pro Tag die Summenspalten', () => {
		expect(januar.tage).toEqual([
			expect.objectContaining({ dateKey: '2026-01-01', text: 'Ruhetag', totalMinuten: 0 }),
			expect.objectContaining({
				dateKey: '2026-01-06',
				text: 'Dif. Urspr.Arbeitssc',
				istMinuten: 476,
				nachtdienst1Minuten: 8,
				totalMinuten: 484
			}),
			expect.objectContaining({ dateKey: '2026-01-22', totalMinuten: 431, ueberzeitMinuten: 31 }),
			// Krankheit mit RT- und CT-Kuerzung: 8.2 h Ist, Total -8.2 h
			expect.objectContaining({
				dateKey: '2026-01-05',
				text: 'Krankheit',
				istMinuten: 492,
				totalMinuten: -492
			})
		]);
		expect(februar.tage[0]).toMatchObject({ dateKey: '2026-02-01', totalMinuten: 466 });
	});

	it('liest die Summenuebersicht', () => {
		expect(januar).toMatchObject({
			sollMinuten: 10824,
			istMinuten: 8812,
			vorperiodeMinuten: 0,
			saldoMonatMinuten: -2012,
			saldoGesamtMinuten: -2012
		});
		expect(februar).toMatchObject({ vorperiodeMinuten: -2012, saldoMonatMinuten: 414 });
	});
});
