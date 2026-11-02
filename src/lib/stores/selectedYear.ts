import { writable } from 'svelte/store';
import { jahrInZurich } from '$background/caluclations/date-helper';

/**
 * Das in den Berechnungen angezeigte Jahr. Bewusst nicht gespeichert: nach dem
 * Jahreswechsel soll die App wieder im laufenden Jahr starten.
 */
export const selectedYear = writable<number>(jahrInZurich());
