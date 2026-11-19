import { describe, expect, it } from 'vitest';
import { formatSaldo, formatStunden, parseStunden } from './stunden';

describe('parseStunden', () => {
	it.each([
		['8.2', 492],
		['8,2', 492],
		['8:12', 492],
		['-3,5', -210],
		['-1:30', -90],
		['160', 9600]
	])('liest %s als %i Minuten', (eingabe, minuten) => {
		expect(parseStunden(eingabe)).toBe(minuten);
	});

	it('gibt fuer eine leere Eingabe null', () => {
		expect(parseStunden('  ')).toBeNull();
	});

	it('gibt fuer Unlesbares NaN', () => {
		expect(parseStunden('acht')).toBeNaN();
	});
});

describe('formatStunden', () => {
	it('formatiert Minuten als Stunden', () => {
		expect(formatStunden(492)).toBe('8.20');
		expect(formatSaldo(-90)).toBe('-1.50');
		expect(formatSaldo(90)).toBe('+1.50');
	});
});
