import { derived, writable } from 'svelte/store';
import { sendWorkerDataMessage } from '$background/messages/messageSender';
import type { AppModeSettings } from '$background/db/appSettings';
import type { SopreDepot } from '$background/api/types/sopretypes';

type AppModeState = AppModeSettings & { loaded: boolean };

/**
 * Der Nutzungsmodus liegt in der DB (wandert mit Backup/Import mit) und wird
 * hier nur fuer die UI gespiegelt.
 */
export const appMode = writable<AppModeState>({ loaded: false, mode: null, selfEmployeeId: null });

/** Einzelnutzer mit gueltiger eigener Person: die UI zeigt nur diese Person. */
export const einzelnutzerId = derived(appMode, ($appMode) =>
	$appMode.mode === 'EINZELNUTZER' ? $appMode.selfEmployeeId : null
);

/** Erster Start, oder die eigene Person fehlt (z. B. nach einem Import). */
export const needsOnboarding = derived(
	appMode,
	($appMode) =>
		$appMode.loaded &&
		($appMode.mode === null ||
			($appMode.mode === 'EINZELNUTZER' && $appMode.selfEmployeeId === null))
);

export async function loadAppMode(): Promise<{ success: boolean; error?: string }> {
	const result = await sendWorkerDataMessage('QUERY_DB', 'GET_APP_MODE');

	if (result.success && result.settings) {
		appMode.set({ loaded: true, ...result.settings });
		return { success: true };
	}

	// Ohne Antwort lieber die bisherige Oberflaeche zeigen als den Nutzer
	// in einem Dialog festzuhalten.
	appMode.set({ loaded: true, mode: 'CTF', selfEmployeeId: null });
	return { success: false, error: result.error };
}

export async function setCtfMode() {
	return await applyResult(
		await sendWorkerDataMessage('INSERT_DB', 'SET_APP_MODE', { mode: 'CTF' })
	);
}

export async function setEinzelnutzerMode(
	self:
		| { selfEmployeeId: string }
		| {
				neuerMitarbeiter: { name: string; employeeIdentification: string; depot: SopreDepot };
		  }
) {
	return await applyResult(
		await sendWorkerDataMessage('INSERT_DB', 'SET_APP_MODE', { mode: 'EINZELNUTZER', ...self })
	);
}

function applyResult(result: { success: boolean; settings?: AppModeSettings; error?: string }) {
	if (result.success && result.settings) {
		appMode.set({ loaded: true, ...result.settings });
	}
	return result;
}
