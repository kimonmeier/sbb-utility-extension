import { eq, inArray } from 'drizzle-orm';
import { db } from './db';
import { appSettings, employee } from './schema';

/**
 * CTF: verwaltet beliebig viele Mitarbeiter.
 * EINZELNUTZER: verwaltet nur sich selbst (die SBB-API liefert ihm nur die eigenen Daten).
 */
export type AppMode = 'CTF' | 'EINZELNUTZER';

export type AppModeSettings = {
	/** null, solange beim ersten Start noch kein Modus gewaehlt wurde. */
	mode: AppMode | null;
	/** Der Mitarbeiter, der im Einzelnutzer-Modus der Nutzer selbst ist. */
	selfEmployeeId: string | null;
};

const KEY_MODE = 'app_mode';
const KEY_SELF_EMPLOYEE = 'self_employee_id';

export async function ladeAppModeSettings(): Promise<AppModeSettings> {
	const rows = await db
		.select()
		.from(appSettings)
		.where(inArray(appSettings.key, [KEY_MODE, KEY_SELF_EMPLOYEE]));
	const werte = new Map(rows.map((row) => [row.key, row.value]));

	const mode = werte.get(KEY_MODE);
	let selfEmployeeId = werte.get(KEY_SELF_EMPLOYEE) ?? null;

	// Nach einem Import oder Loeschen kann der Verweis ins Leere zeigen.
	if (selfEmployeeId) {
		const vorhanden = await db.query.employee.findFirst({
			where: eq(employee.id, selfEmployeeId)
		});
		if (!vorhanden) selfEmployeeId = null;
	}

	return {
		mode: mode === 'CTF' || mode === 'EINZELNUTZER' ? mode : null,
		selfEmployeeId
	};
}

async function setzeWert(key: string, value: string | null) {
	if (value === null) {
		await db.delete(appSettings).where(eq(appSettings.key, key));
		return;
	}

	await db
		.insert(appSettings)
		.values({ key, value })
		.onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

export async function speichereAppModeSettings(settings: {
	mode: AppMode;
	selfEmployeeId: string | null;
}) {
	await setzeWert(KEY_MODE, settings.mode);
	// Beim Wechsel auf CTF bleibt der Verweis stehen, damit ein spaeterer
	// Wechsel zurueck die eigene Person schon vorauswaehlt.
	if (settings.selfEmployeeId !== null || settings.mode === 'EINZELNUTZER') {
		await setzeWert(KEY_SELF_EMPLOYEE, settings.selfEmployeeId);
	}
}

/** Im Einzelnutzer-Modus mit gueltiger eigener Person sind keine weiteren Mitarbeiter erlaubt. */
export async function istEinzelnutzerEingerichtet(): Promise<boolean> {
	const settings = await ladeAppModeSettings();
	return settings.mode === 'EINZELNUTZER' && settings.selfEmployeeId !== null;
}
