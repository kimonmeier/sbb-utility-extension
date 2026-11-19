/** Minuten als Stunden mit zwei Nachkommastellen, z. B. 492 -> "8.20". */
export function formatStunden(minuten: number): string {
	return (minuten / 60).toFixed(2);
}

/** Wie formatStunden, aber mit Vorzeichen fuer Salden. */
export function formatSaldo(minuten: number): string {
	return `${minuten >= 0 ? '+' : ''}${formatStunden(minuten)}`;
}

/**
 * Liest eine Stundeneingabe in Minuten: "8.2", "8,2", "-3,5" oder "8:12".
 * Leer ergibt null (= nicht erfasst), Unlesbares NaN.
 */
export function parseStunden(eingabe: string): number | null {
	const text = eingabe.trim();
	if (text === '') {
		return null;
	}

	const hhmm = text.match(/^(-?)(\d+):([0-5]\d)$/);
	if (hhmm) {
		const minuten = Number(hhmm[2]) * 60 + Number(hhmm[3]);
		return hhmm[1] ? -minuten : minuten;
	}

	if (!/^-?\d+([.,]\d+)?$/.test(text)) {
		return NaN;
	}
	return Math.round(Number(text.replace(',', '.')) * 60);
}
