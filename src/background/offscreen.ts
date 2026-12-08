import { and, eq, gte, lte, max, min } from 'drizzle-orm';
import { synchronizeTourenForAllEmployees } from './api/syncLogic';
import { db, initDatabaseAndMigrate } from './db/db';
import {
	exportDatabaseAsJson,
	exportDatabaseFile,
	importDatabaseFile,
	importDatabaseFromJson,
	resetDatabase
} from './db/backup';
import {
	employee,
	employeeArbeitsverhaeltnis,
	employeeFerienanspruch,
	employeeLinie,
	jahrestourenplan,
	touren,
	zeitkontenSnapshots
} from './db/schema';
import { createOffscreenListener } from './messages/messageReciever';
import { arrayBufferToBase64, base64ToArrayBuffer } from '$lib/utils/base64';
import { CalulcationEngine } from './caluclations/engine';
import type { CalculationLogEntry } from './caluclations/rules/types';
import { RUHETAGE_SOLL, type AccountId } from './caluclations/types';
import { countSaturdaysInYear, jahrInZurich, toZonedDateKey } from './caluclations/date-helper';
import { isKompensationstagType, isRuhetagType } from './caluclations/tour-helper';
import { collectFerienChargeTargets } from './caluclations/holiday-schedule';
import { collectKuerzungenChargeTargets } from './caluclations/kuerzungen-helper';
import { bewerteAlleGruppen, erzeugeHochrechnung } from './caluclations/linie/store';
import { importiereJahrestourenplan } from './db/jahrestourenplan';
import {
	ladeFehlendeUndManuelleTage,
	loescheManuellenTag,
	speichereManuellenTag
} from './db/manuelleTage';
import {
	istEinzelnutzerEingerichtet,
	ladeAppModeSettings,
	speichereAppModeSettings
} from './db/appSettings';
import { sendWorkerMessage } from './messages/messageSender';
import { ladeJahresDaten } from './caluclations/jahres-daten';
import {
	berechneGlzFuerJahr,
	importiereZeitnachweis,
	ladeGlzEingaben,
	ladeImportierteMonate,
	loescheZeitnachweis,
	speichereGlzEingaben,
	vorschlagUebertrag
} from './caluclations/glz/store';

/**
 * Der Service Worker kann nach einem Neustart erneut INIT_DB schicken, waehrend
 * dieses Dokument weiterlaeuft. Die Initialisierung laeuft deshalb nur einmal;
 * spaetere Aufrufe warten auf dasselbe Ergebnis.
 */
let initDbPromise: Promise<{ success: boolean; error?: string }> | null = null;
let keepAliveStarted = false;

function initDbOnce() {
	initDbPromise ??= initDatabaseAndMigrate()
		.then(() => {
			if (!keepAliveStarted) {
				keepAliveStarted = true;
				setInterval(async () => {
					await sendWorkerMessage('KEEP_ALIVE');
				}, 15000);
			}
			return { success: true };
		})
		.catch((error) => {
			console.error('Error initializing database:', error);
			// Beim naechsten Versuch neu starten statt den Fehler festzuhalten.
			initDbPromise = null;
			return { success: false, error: String(error) };
		});

	return initDbPromise;
}

createOffscreenListener({
	INIT_DB: async () => {
		return await initDbOnce();
	},
	SYNC_API: async (payload) => {
		console.log('Syncing with API');

		try {
			await synchronizeTourenForAllEmployees(payload.api_token);

			return { success: true };
		} catch (error) {
			console.error('Error during API sync:', error);
			return { success: false, error: String(error) };
		}
	},
	RESET_DB: async () => {
		try {
			await resetDatabase();
			return { success: true };
		} catch (error) {
			console.error('Error resetting database:', error);
			return { success: false, error: String(error) };
		}
	},
	EXPORT_DB_SQLITE: async () => {
		try {
			const file = await exportDatabaseFile();
			const buffer = await file.arrayBuffer();
			return { success: true, fileBase64: arrayBufferToBase64(buffer) };
		} catch (error) {
			console.error('Error exporting database file:', error);
			return { success: false, error: String(error) };
		}
	},
	IMPORT_DB_SQLITE: async (payload) => {
		try {
			const buffer = base64ToArrayBuffer(payload.fileBase64);
			await importDatabaseFile(new Blob([buffer]));
			return { success: true };
		} catch (error) {
			console.error('Error importing database file:', error);
			return { success: false, error: String(error) };
		}
	},
	EXPORT_DB_JSON: async () => {
		try {
			const json = await exportDatabaseAsJson();
			return { success: true, json };
		} catch (error) {
			console.error('Error exporting database as JSON:', error);
			return { success: false, error: String(error) };
		}
	},
	IMPORT_DB_JSON: async (payload) => {
		try {
			await importDatabaseFromJson(payload.json);
			return { success: true };
		} catch (error) {
			console.error('Error importing database from JSON:', error);
			return { success: false, error: String(error) };
		}
	},
	QUERY_DB: {
		GET_APP_MODE: async () => {
			try {
				return { success: true, settings: await ladeAppModeSettings() };
			} catch (error) {
				console.error('Error querying app mode:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_FEHLENDE_TAGE: async (payload) => {
			try {
				return {
					success: true,
					...(await ladeFehlendeUndManuelleTage(payload.employeeId, payload.jahr))
				};
			} catch (error) {
				console.error('Error querying fehlende Tage:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EPMLOYEES: async () => {
			try {
				const employees = await db.query.employee.findMany({
					orderBy: (entry) => entry.employeeId
				});

				return {
					success: true,
					employees: employees.map((employee) => ({
						id: employee.id,
						name: employee.name,
						employeeIdentification: employee.employeeId,
						depot: employee.depot
					}))
				};
			} catch (error) {
				console.error('Error querying employees:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_BY_ID: async (payload) => {
			try {
				const employeeRecord = await db.query.employee.findFirst({
					where: eq(employee.id, payload.employeeId)
				});

				return {
					success: true,
					employee: {
						id: employeeRecord?.id ?? '',
						name: employeeRecord?.name ?? '',
						employeeIdentification: employeeRecord?.employeeId ?? ''
					}
				};
			} catch (error) {
				console.error('Error querying employee by ID:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_TOUREN: async () => {
			try {
				const touren = await db.query.touren.findMany();

				return {
					success: true,
					touren: touren.map((tour) => ({
						id: tour.id,
						name: tour.abkuerzung ?? ''
					}))
				};
			} catch (error) {
				console.error('Error querying touren:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_FERIENANSPRUCH: async (payload) => {
			try {
				const ferienanspruch = await db.query.employeeFerienanspruch.findMany({
					where: eq(employeeFerienanspruch.employee, payload.employeeId),
					orderBy: (entry) => entry.jahr
				});

				return {
					success: true,
					ferienanspruch: ferienanspruch.map((entry) => ({
						id: entry.id,
						jahr: entry.jahr,
						ferienAnspruchInTagen: entry.ferienAnspruchInTagen
					}))
				};
			} catch (error) {
				console.error('Error querying employeeFerienanspruch:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_ARBEITSVERHAELTNIS: async (payload) => {
			try {
				const arbeitsverhaeltnisse = await db.query.employeeArbeitsverhaeltnis.findMany({
					where: eq(employeeArbeitsverhaeltnis.employee, payload.employeeId),
					orderBy: (entry) => entry.von
				});

				return {
					success: true,
					arbeitsverhaeltnisse: arbeitsverhaeltnisse.map((entry) => ({
						id: entry.id,
						von: entry.von,
						bis: entry.bis,
						pensumProzent: entry.pensumProzent
					}))
				};
			} catch (error) {
				console.error('Error querying employeeArbeitsverhaeltnis:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_JAHRESTOURENPLAENE: async (payload) => {
			try {
				const employeeRecord = await db.query.employee.findFirst({
					where: eq(employee.id, payload.employeeId)
				});

				if (!employeeRecord) {
					return { success: false, error: 'Employee not found' };
				}

				const plaene = await db.query.jahrestourenplan.findMany({
					where: and(
						eq(jahrestourenplan.jahr, payload.jahr),
						eq(jahrestourenplan.depot, employeeRecord.depot)
					)
				});

				return {
					success: true,
					plaene: plaene
						.map((plan) => ({
							id: plan.id,
							depot: plan.depot,
							gruppe: plan.gruppe,
							wochenschema: plan.wochenschema,
							jahr: plan.jahr,
							gueltigVon: toZonedDateKey(plan.gueltigVon),
							gueltigBis: toZonedDateKey(plan.gueltigBis),
							zyklusLaenge: plan.zyklusLaenge
						}))
						.sort((a, b) => a.gruppe.localeCompare(b.gruppe))
				};
			} catch (error) {
				console.error('Error querying jahrestourenplan:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_LINIE: async (payload) => {
			try {
				const zuweisungen = await db
					.select({
						id: employeeLinie.id,
						jahr: employeeLinie.jahr,
						planId: employeeLinie.plan,
						gruppe: jahrestourenplan.gruppe,
						zyklusLaenge: jahrestourenplan.zyklusLaenge,
						linie: employeeLinie.linie,
						quelle: employeeLinie.quelle,
						trefferquote: employeeLinie.trefferquote
					})
					.from(employeeLinie)
					.innerJoin(jahrestourenplan, eq(employeeLinie.plan, jahrestourenplan.id))
					.where(eq(employeeLinie.employee, payload.employeeId));

				return { success: true, zuweisungen };
			} catch (error) {
				console.error('Error querying employeeLinie:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_GLZ_EINGABEN: async (payload) => {
			try {
				const [eingaben, vorschlagUebertragMinuten, importierteMonate] = await Promise.all([
					ladeGlzEingaben(payload.employeeId, payload.jahr),
					vorschlagUebertrag(payload.employeeId, payload.jahr),
					ladeImportierteMonate(payload.employeeId)
				]);

				return { success: true, eingaben, vorschlagUebertragMinuten, importierteMonate };
			} catch (error) {
				console.error('Error querying GLZ inputs:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_LINIEN_BEWERTUNG: async (payload) => {
			try {
				const bewertungen = await bewerteAlleGruppen(payload.employeeId, payload.jahr);

				return {
					success: true,
					bewertungen: bewertungen.map(({ plan, ergebnis }) => ({
						gruppe: plan.gruppe,
						planId: plan.id,
						erkannt: ergebnis.kind === 'erkannt',
						linie: ergebnis.kind === 'erkannt' ? ergebnis.linie : null,
						trefferquote: Math.round(
							(ergebnis.kind === 'erkannt' ? ergebnis.trefferquote : ergebnis.besteTrefferquote) *
								100
						),
						bewertbareTage: ergebnis.bewertbareTage,
						grund: ergebnis.kind === 'unklar' ? ergebnis.grund : null
					}))
				};
			} catch (error) {
				console.error('Error evaluating linien detection:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_VERFUEGBARE_JAHRE: async () => {
			try {
				const jahre = new Set<number>([jahrInZurich()]);

				const [bereich] = await db
					.select({ erster: min(touren.datum), letzter: max(touren.datum) })
					.from(touren);
				if (bereich?.erster && bereich?.letzter) {
					for (
						let jahr = jahrInZurich(bereich.erster);
						jahr <= jahrInZurich(bereich.letzter);
						jahr += 1
					) {
						jahre.add(jahr);
					}
				}

				const plaene = await db
					.selectDistinct({ jahr: jahrestourenplan.jahr })
					.from(jahrestourenplan);
				for (const plan of plaene) {
					jahre.add(plan.jahr);
				}

				return { success: true, jahre: [...jahre].sort((a, b) => b - a) };
			} catch (error) {
				console.error('Error querying available years:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_ALL_EMPLOYEE_CALUCULATION: async (payload) => {
			try {
				const employees = await db.query.employee.findMany();

				const results: {
					id: string;
					name: string;
					employeeId: string;
					ruhetage: number;
					kompensationstage: number;
					ferien: number;
					logs: CalculationLogEntry[];
				}[] = [];
				for (const employee of employees) {
					const engine = new CalulcationEngine();
					const { alleZeilen, ferienAnspruchInTagen } = await ladeJahresDaten(
						employee.id,
						payload.year
					);

					engine.initContext(alleZeilen, payload.year, ferienAnspruchInTagen);
					const scores = engine.calculateScores(alleZeilen);

					results.push({
						id: employee.id,
						name: employee.name,
						employeeId: employee.employeeId,
						ruhetage: scores.ruhetage,
						kompensationstage: scores.kompensationstage,
						ferien: scores.ferien,
						logs: scores.log
					});
				}

				return {
					success: true,
					calculations: results
				};
			} catch (error) {
				console.error('Error calculating employee calculations:', error);
				return { success: false, error: String(error) };
			}
		},
		GET_EMPLOYEE_CALUCULATION: async (payload) => {
			try {
				const year = payload.year ?? jahrInZurich();
				const employeeRecord = await db.query.employee.findFirst({
					where: eq(employee.id, payload.employeeId)
				});

				if (!employeeRecord) {
					return { success: false, error: 'Employee not found' };
				}

				const { alleZeilen, hochgerechnet, ferienAnspruchInTagen } = await ladeJahresDaten(
					payload.employeeId,
					year
				);

				const engine = new CalulcationEngine();
				engine.initContext(alleZeilen, year, ferienAnspruchInTagen);
				const scores = engine.calculateScores(alleZeilen);

				const ferienChargeTargets = collectFerienChargeTargets(alleZeilen);
				const ferienAnteil = { ruhetage: 0, kompensationstage: 0 };
				for (const account of ferienChargeTargets.values()) {
					if (account === '9047') {
						ferienAnteil.ruhetage += 1;
					} else if (account === '9046') {
						ferienAnteil.kompensationstage += 1;
					}
				}

				const kuerzungenChargeTargets = collectKuerzungenChargeTargets(
					alleZeilen,
					year,
					ferienAnspruchInTagen
				);
				const kuerzungen = { ruhetage: 0, kompensationstage: 0, ferien: 0 };
				for (const account of [...kuerzungenChargeTargets.values()].flat()) {
					if (account === '9047') {
						kuerzungen.ruhetage += 1;
					} else if (account === '9046') {
						kuerzungen.kompensationstage += 1;
					} else if (account === '9040') {
						kuerzungen.ferien += 1;
					}
				}

				const geplant = {
					ruhetage: alleZeilen.filter((tour) => isRuhetagType(tour.abkuerzung)).length,
					kompensationstage: alleZeilen.filter((tour) => isKompensationstagType(tour.abkuerzung))
						.length
				};
				const hochgerechneteTage = {
					ruhetage: hochgerechnet.filter((tour) => isRuhetagType(tour.abkuerzung)).length,
					kompensationstage: hochgerechnet.filter((tour) => isKompensationstagType(tour.abkuerzung))
						.length,
					daten: hochgerechnet.map((tour) => toZonedDateKey(tour.datum))
				};

				const glz = await berechneGlzFuerJahr(payload.employeeId, year);

				// Die Zeitkonten laufen pro Kalenderjahr; fuer ein vergangenes Jahr
				// zaehlt deshalb der letzte Stand aus jenem Jahr, nicht der heutige.
				const snapshots = await db.query.zeitkontenSnapshots.findMany({
					where: and(
						eq(zeitkontenSnapshots.employee, payload.employeeId),
						gte(zeitkontenSnapshots.snapshotDate, `${year}-01-01`),
						lte(zeitkontenSnapshots.snapshotDate, `${year}-12-31`)
					)
				});
				const latestSnapshotByAccount = new Map<string, (typeof snapshots)[number]>();
				for (const snapshot of snapshots) {
					const existing = latestSnapshotByAccount.get(snapshot.sapLeaveTypeId);
					if (!existing || snapshot.snapshotDate > existing.snapshotDate) {
						latestSnapshotByAccount.set(snapshot.sapLeaveTypeId, snapshot);
					}
				}
				const aktuell: Partial<Record<AccountId, number>> = {};
				for (const [accountId, snapshot] of latestSnapshotByAccount.entries()) {
					aktuell[accountId as AccountId] = Number(snapshot.anzahl);
				}

				return {
					success: true,
					calculation: {
						year,
						scores: {
							ferien: scores.ferien,
							kompensationstage: scores.kompensationstage,
							ruhetage: scores.ruhetage
						},
						soll: { ruhetage: RUHETAGE_SOLL, kompensationstage: countSaturdaysInYear(year) },
						geplant,
						hochgerechnet: hochgerechneteTage,
						ferienAnteil,
						aktuell,
						kuerzungen,
						glz: {
							uebertragMinuten: glz.uebertragMinuten,
							monate: glz.monate,
							endsaldoMinuten: glz.endsaldoMinuten,
							monateOhneSoll: glz.monateOhneSoll
						},
						log: scores.log
					}
				};
			} catch (error) {
				console.error('Error calculating employee calculation:', error);
				return { success: false, error: String(error) };
			}
		}
	},
	INSERT_DB: {
		SET_APP_MODE: async (payload) => {
			try {
				if (payload.mode === 'CTF') {
					await speichereAppModeSettings({ mode: 'CTF', selfEmployeeId: null });
					return { success: true, settings: await ladeAppModeSettings() };
				}

				let selfEmployeeId = payload.selfEmployeeId ?? null;

				if (payload.neuerMitarbeiter) {
					const [neu] = await db
						.insert(employee)
						.values({
							name: payload.neuerMitarbeiter.name,
							employeeId: payload.neuerMitarbeiter.employeeIdentification,
							depot: payload.neuerMitarbeiter.depot
						})
						.returning();
					selfEmployeeId = neu.id;
				} else if (selfEmployeeId) {
					const vorhanden = await db.query.employee.findFirst({
						where: eq(employee.id, selfEmployeeId)
					});
					if (!vorhanden) {
						return { success: false, error: 'Mitarbeiter nicht gefunden' };
					}
				} else {
					return { success: false, error: 'Keine eigene Person angegeben' };
				}

				// Weitere Mitarbeiter bleiben erhalten, werden aber im Einzelnutzer-
				// Modus weder angezeigt noch synchronisiert.
				await speichereAppModeSettings({ mode: 'EINZELNUTZER', selfEmployeeId });
				return { success: true, settings: await ladeAppModeSettings() };
			} catch (error) {
				console.error('Error setting app mode:', error);
				return { success: false, error: String(error) };
			}
		},
		INSERT_EMPLOYEE: async (payload) => {
			try {
				if (await istEinzelnutzerEingerichtet()) {
					return {
						success: false,
						error: 'Im Einzelnutzer-Modus koennen keine weiteren Mitarbeiter erfasst werden'
					};
				}

				console.log('Inserting employee:', payload);

				const newEmployee = await db
					.insert(employee)
					.values({
						name: payload.name,
						employeeId: payload.employeeIdentification,
						depot: payload.depot
					})
					.returning();

				return {
					success: true,
					employee: {
						id: newEmployee[0].id,
						name: newEmployee[0].name,
						employeeIdentification: newEmployee[0].employeeId,
						depot: newEmployee[0].depot
					}
				};
			} catch (error) {
				console.error('Error inserting employee:', error);
				return { success: false, error: String(error) };
			}
		},
		UPSERT_MANUELLER_TAG: async (payload) => {
			try {
				await speichereManuellenTag(payload);
				return { success: true };
			} catch (error) {
				console.error('Error upserting manueller Tag:', error);
				return { success: false, error: String(error) };
			}
		},
		UPSERT_EMPLOYEE_FERIENANSPRUCH: async (payload) => {
			try {
				await db
					.insert(employeeFerienanspruch)
					.values({
						employee: payload.employeeId,
						jahr: payload.jahr,
						ferienAnspruchInTagen: payload.ferienAnspruchInTagen
					})
					.onConflictDoUpdate({
						target: [employeeFerienanspruch.employee, employeeFerienanspruch.jahr],
						set: { ferienAnspruchInTagen: payload.ferienAnspruchInTagen }
					});

				return { success: true };
			} catch (error) {
				console.error('Error upserting employeeFerienanspruch:', error);
				return { success: false, error: String(error) };
			}
		},
		UPSERT_EMPLOYEE_GLZ_EINGABEN: async (payload) => {
			try {
				await speichereGlzEingaben(payload.employeeId, payload.jahr, {
					sollProMonat: payload.sollProMonat,
					uebertragMinuten: payload.uebertragMinuten
				});

				return { success: true };
			} catch (error) {
				console.error('Error upserting GLZ inputs:', error);
				return { success: false, error: String(error) };
			}
		},
		UPSERT_EMPLOYEE_LINIE: async (payload) => {
			try {
				await db
					.insert(employeeLinie)
					.values({
						employee: payload.employeeId,
						jahr: payload.jahr,
						plan: payload.planId,
						linie: payload.linie,
						quelle: 'MANUAL',
						trefferquote: null,
						erkanntAm: null
					})
					.onConflictDoUpdate({
						target: [employeeLinie.employee, employeeLinie.jahr],
						set: {
							plan: payload.planId,
							linie: payload.linie,
							quelle: 'MANUAL',
							trefferquote: null,
							erkanntAm: null
						}
					});

				// Die Hochrechnung haengt an der Zuweisung und muss mitziehen.
				await erzeugeHochrechnung(payload.employeeId, payload.jahr);

				return { success: true };
			} catch (error) {
				console.error('Error upserting employeeLinie:', error);
				return { success: false, error: String(error) };
			}
		},
		IMPORT_SAP_ZEITNACHWEIS: async (payload) => {
			try {
				await importiereZeitnachweis(payload.employeeId, payload.monate);
				return { success: true };
			} catch (error) {
				console.error('Error importing SAP Zeitnachweis:', error);
				return { success: false, error: String(error) };
			}
		},
		IMPORT_JAHRESTOURENPLAN: async (payload) => {
			try {
				const datei = await importiereJahrestourenplan(payload.json);
				return { success: true, gruppen: datei.gruppen.length };
			} catch (error) {
				console.error('Error importing jahrestourenplan:', error);
				return { success: false, error: String(error) };
			}
		},
		INSERT_EMPLOYEE_ARBEITSVERHAELTNIS: async (payload) => {
			try {
				const vonDate = new Date(payload.von);
				const entries = await db.query.employeeArbeitsverhaeltnis
					.findMany({
						where: eq(employeeArbeitsverhaeltnis.employee, payload.employeeId)
					})
					.then((entries) =>
						entries.map((entry) => ({
							...entry,
							von: new Date(entry.von),
							bis: entry.bis ? new Date(entry.bis) : null
						}))
					)
					.then((entries) => entries.sort((a, b) => a.von.getTime() - b.von.getTime()));

				const firstEntryAfter = entries.find((entry) => entry.von > vonDate);
				const lastEntryBefore = entries.findLast((entry) => entry.von <= vonDate);

				if (firstEntryAfter) {
					await db
						.update(employeeArbeitsverhaeltnis)
						.set({ bis: vonDate })
						.where(eq(employeeArbeitsverhaeltnis.id, firstEntryAfter.id));
				}

				if (lastEntryBefore && (!lastEntryBefore.bis || lastEntryBefore.bis > vonDate)) {
					await db
						.update(employeeArbeitsverhaeltnis)
						.set({ bis: vonDate })
						.where(eq(employeeArbeitsverhaeltnis.id, lastEntryBefore.id));
				}

				await db.insert(employeeArbeitsverhaeltnis).values({
					employee: payload.employeeId,
					von: vonDate,
					pensumProzent: payload.pensumProzent
				});

				return { success: true };
			} catch (error) {
				console.error('Error inserting employeeArbeitsverhaeltnis:', error);
				return { success: false, error: String(error) };
			}
		}
	},
	DELETE_DB: {
		DELETE_EMPLOYEE: async (payload) => {
			try {
				await db.delete(employee).where(eq(employee.id, payload.employeeId));

				return { success: true };
			} catch (error) {
				console.error('Error deleting employee:', error);
				return { success: false, error: String(error) };
			}
		},
		DELETE_MANUELLER_TAG: async (payload) => {
			try {
				await loescheManuellenTag(payload.id);
				return { success: true };
			} catch (error) {
				console.error('Error deleting manueller Tag:', error);
				return { success: false, error: String(error) };
			}
		},
		DELETE_EMPLOYEE_FERIENANSPRUCH: async (payload) => {
			try {
				await db.delete(employeeFerienanspruch).where(eq(employeeFerienanspruch.id, payload.id));

				return { success: true };
			} catch (error) {
				console.error('Error deleting employeeFerienanspruch:', error);
				return { success: false, error: String(error) };
			}
		},
		DELETE_EMPLOYEE_ARBEITSVERHAELTNIS: async (payload) => {
			try {
				await db
					.delete(employeeArbeitsverhaeltnis)
					.where(eq(employeeArbeitsverhaeltnis.id, payload.id));

				return { success: true };
			} catch (error) {
				console.error('Error deleting employeeArbeitsverhaeltnis:', error);
				return { success: false, error: String(error) };
			}
		},
		DELETE_SAP_ZEITNACHWEIS: async (payload) => {
			try {
				await loescheZeitnachweis(payload.employeeId, payload.jahr, payload.monat);
				return { success: true };
			} catch (error) {
				console.error('Error deleting SAP Zeitnachweis:', error);
				return { success: false, error: String(error) };
			}
		},
		DELETE_EMPLOYEE_LINIE: async (payload) => {
			try {
				const zuweisung = await db.query.employeeLinie.findFirst({
					where: eq(employeeLinie.id, payload.id)
				});

				if (!zuweisung) {
					return { success: true };
				}

				await db.delete(employeeLinie).where(eq(employeeLinie.id, payload.id));
				// Ohne Zuweisung gibt es nichts hochzurechnen; der Aufruf raeumt
				// die bisherigen Prognosetage weg.
				await erzeugeHochrechnung(zuweisung.employee, zuweisung.jahr);

				return { success: true };
			} catch (error) {
				console.error('Error deleting employeeLinie:', error);
				return { success: false, error: String(error) };
			}
		}
	}
});
