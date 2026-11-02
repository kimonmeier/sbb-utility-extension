import { SopreDepot } from '$background/api/types/sopretypes';
import { m } from '@/paraglide/messages';

const MITARBEITER_ID_MUSTER = /^(E|U)([0-9]{6})$/;

/** Gross geschriebene Mitarbeiter-ID, oder null wenn sie nicht dem Muster E/U + 6 Ziffern entspricht. */
export function normalisiereMitarbeiterId(value: string): string | null {
	const upperCase = value.trim().toUpperCase();
	return MITARBEITER_ID_MUSTER.test(upperCase) ? upperCase : null;
}

export function getDepotLabel(depot: SopreDepot): string {
	switch (depot) {
		case SopreDepot.UNBEKANNT:
			return m.depot_unknown();
		case SopreDepot.OLTEN:
			return m.depot_olten();
		case SopreDepot.BASEL:
			return m.depot_basel();
		case SopreDepot.AARAU:
			return m.depot_aarau();
		default:
			return depot;
	}
}
