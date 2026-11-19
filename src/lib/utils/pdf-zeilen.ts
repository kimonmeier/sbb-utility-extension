/** Toleranz in PDF-Punkten, innerhalb der zwei Textstuecke auf derselben Zeile liegen. */
const ZEILEN_TOLERANZ = 2;

/**
 * Liest den Text eines PDFs zeilenweise, links nach rechts. pdf.js liefert nur
 * einzelne Textstuecke mit Position; Zeilen entstehen ueber die y-Koordinate.
 * pdf.js wird erst hier geladen, damit es den Start der Seitenleiste nicht bremst.
 */
export async function lesePdfZeilen(datei: File): Promise<string[]> {
	const pdfjs = await import('pdfjs-dist');
	const { default: PdfWorker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?worker');
	pdfjs.GlobalWorkerOptions.workerPort ??= new PdfWorker();

	const dokument = await pdfjs.getDocument({ data: new Uint8Array(await datei.arrayBuffer()) })
		.promise;
	const zeilen: string[] = [];

	for (let seite = 1; seite <= dokument.numPages; seite += 1) {
		const inhalt = await (await dokument.getPage(seite)).getTextContent();
		const reihen: { y: number; stuecke: { x: number; text: string }[] }[] = [];

		for (const item of inhalt.items) {
			if (!('str' in item) || !item.str.trim()) {
				continue;
			}
			const [, , , , x, y] = item.transform as number[];
			let reihe = reihen.find((kandidat) => Math.abs(kandidat.y - y) < ZEILEN_TOLERANZ);
			if (!reihe) {
				reihe = { y, stuecke: [] };
				reihen.push(reihe);
			}
			reihe.stuecke.push({ x, text: item.str.trim() });
		}

		reihen.sort((a, b) => b.y - a.y);
		for (const reihe of reihen) {
			zeilen.push(
				reihe.stuecke
					.sort((a, b) => a.x - b.x)
					.map((stueck) => stueck.text)
					.join(' ')
			);
		}
	}

	await dokument.destroy();
	return zeilen;
}
