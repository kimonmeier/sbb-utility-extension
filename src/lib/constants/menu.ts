import type { MenuItem } from '$lib/types';
import { Calculator, Home, PersonStanding, Settings } from '$lib/icons';
import { navigateTo } from '$lib/stores/navigation';
import { m } from '@/paraglide/messages.js';

/** Im Einzelnutzer-Modus fuehren die Eintraege direkt auf die eigene Person statt auf Listen. */
export function getMenuItems(einzelnutzer: boolean): MenuItem[] {
	return [
		{ icon: Home, label: m.nav_home, page: 'home', action: () => navigateTo('home') },
		{
			icon: PersonStanding,
			label: einzelnutzer ? m.nav_my_profile : m.nav_employees,
			page: 'employees',
			action: () => navigateTo('employees')
		},
		{
			icon: einzelnutzer ? Calculator : PersonStanding,
			label: einzelnutzer ? m.nav_my_calculation : m.nav_caluclations,
			page: 'caluclations',
			action: () => navigateTo('caluclations')
		},
		{
			icon: Settings,
			label: m.nav_settings,
			page: 'settings',
			action: () => navigateTo('settings')
		}
	];
}
