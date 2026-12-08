import { createWorkerListener } from './messages/messageReciever';
import { sendOffscreenDataMessage, sendOffscreenMessage } from './messages/messageSender';

const TARGET_URLS = ['https://sopreweb-tourenplan-api.app.sbb.ch/mitarbeiter/check*'];

let currentToken: string | null = null;

async function setupOffscreenDocument() {
	const offscreenUrl = chrome.runtime.getURL('offscreen.html');
	const existingContexts = await chrome.runtime.getContexts({
		contextTypes: ['OFFSCREEN_DOCUMENT'],
		documentUrls: [offscreenUrl]
	});

	if (existingContexts.length > 0) return;

	await chrome.offscreen.createDocument({
		url: 'offscreen.html',
		reasons: ['WORKERS'],
		justification: 'Run SQLite Wasm database in Web Worker'
	});
}

/**
 * Laeuft hoechstens einmal pro Service-Worker-Instanz. Chrome beendet den Worker
 * im Leerlauf und weckt ihn ohne onStartup wieder auf -- deshalb startet auch
 * die erste Nachricht der UI die Initialisierung.
 */
let dbReadyPromise: Promise<{ success: boolean; error?: string }> | null = null;
let dbReady = false;

function ensureDbInitialized() {
	dbReadyPromise ??= (async () => {
		console.log('Initializing worker...');
		try {
			await setupOffscreenDocument();
			const result = await sendOffscreenMessage('INIT_DB');
			console.log('Database initialized in offscreen document:', result);

			if (result?.success) {
				dbReady = true;
				return { success: true };
			}

			dbReadyPromise = null;
			return { success: false, error: result?.error ?? 'Unbekannter Fehler' };
		} catch (error) {
			console.error('Error initializing database:', error);
			dbReadyPromise = null;
			return { success: false, error: String(error) };
		}
	})();

	return dbReadyPromise;
}

// Der Listener wird sofort registriert, damit die UI auch waehrend der
// Initialisierung eine Antwort bekommt statt "Receiving end does not exist".
createWorkerListener({
	PING: async () => {
		return { success: true, dbReady };
	},
	WAIT_FOR_DB: async () => {
		return await ensureDbInitialized();
	},
	SYNC_API_WORKER: async () => {
		if (!currentToken) {
			return { success: false, error: 'Es wurde kein Token gefunden!' };
		}

		return await sendOffscreenMessage('SYNC_API', {
			api_token: currentToken
		});
	},
	RESET_DB: async () => {
		return await sendOffscreenMessage('RESET_DB');
	},
	EXPORT_DB_SQLITE: async () => {
		return await sendOffscreenMessage('EXPORT_DB_SQLITE');
	},
	IMPORT_DB_SQLITE: async (payload) => {
		return await sendOffscreenMessage('IMPORT_DB_SQLITE', payload);
	},
	EXPORT_DB_JSON: async () => {
		return await sendOffscreenMessage('EXPORT_DB_JSON');
	},
	IMPORT_DB_JSON: async (payload) => {
		return await sendOffscreenMessage('IMPORT_DB_JSON', payload);
	},
	QUERY_DB: {
		GET_APP_MODE: async () => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_APP_MODE');
		},
		GET_EPMLOYEES: async () => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EPMLOYEES');
		},
		GET_EMPLOYEE_BY_ID: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_BY_ID', payload);
		},
		GET_TOUREN: async () => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_TOUREN');
		},
		GET_EMPLOYEE_FERIENANSPRUCH: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_FERIENANSPRUCH', payload);
		},
		GET_EMPLOYEE_ARBEITSVERHAELTNIS: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_ARBEITSVERHAELTNIS', payload);
		},
		GET_FEHLENDE_TAGE: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_FEHLENDE_TAGE', payload);
		},
		GET_VERFUEGBARE_JAHRE: async () => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_VERFUEGBARE_JAHRE');
		},
		GET_ALL_EMPLOYEE_CALUCULATION: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_ALL_EMPLOYEE_CALUCULATION', payload);
		},
		GET_EMPLOYEE_CALUCULATION: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_CALUCULATION', payload);
		},
		GET_JAHRESTOURENPLAENE: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_JAHRESTOURENPLAENE', payload);
		},
		GET_EMPLOYEE_LINIE: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_LINIE', payload);
		},
		GET_EMPLOYEE_GLZ_EINGABEN: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_GLZ_EINGABEN', payload);
		},
		GET_EMPLOYEE_LINIEN_BEWERTUNG: async (payload) => {
			return await sendOffscreenDataMessage('QUERY_DB', 'GET_EMPLOYEE_LINIEN_BEWERTUNG', payload);
		}
	},
	INSERT_DB: {
		SET_APP_MODE: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'SET_APP_MODE', payload);
		},
		INSERT_EMPLOYEE: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'INSERT_EMPLOYEE', payload);
		},
		UPSERT_MANUELLER_TAG: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'UPSERT_MANUELLER_TAG', payload);
		},
		UPSERT_EMPLOYEE_FERIENANSPRUCH: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'UPSERT_EMPLOYEE_FERIENANSPRUCH', payload);
		},
		INSERT_EMPLOYEE_ARBEITSVERHAELTNIS: async (payload) => {
			return await sendOffscreenDataMessage(
				'INSERT_DB',
				'INSERT_EMPLOYEE_ARBEITSVERHAELTNIS',
				payload
			);
		},
		UPSERT_EMPLOYEE_GLZ_EINGABEN: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'UPSERT_EMPLOYEE_GLZ_EINGABEN', payload);
		},
		UPSERT_EMPLOYEE_LINIE: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'UPSERT_EMPLOYEE_LINIE', payload);
		},
		IMPORT_SAP_ZEITNACHWEIS: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'IMPORT_SAP_ZEITNACHWEIS', payload);
		},
		IMPORT_JAHRESTOURENPLAN: async (payload) => {
			return await sendOffscreenDataMessage('INSERT_DB', 'IMPORT_JAHRESTOURENPLAN', payload);
		}
	},
	DELETE_DB: {
		DELETE_EMPLOYEE: async (payload) => {
			return await sendOffscreenDataMessage('DELETE_DB', 'DELETE_EMPLOYEE', payload);
		},
		DELETE_MANUELLER_TAG: async (payload) => {
			return await sendOffscreenDataMessage('DELETE_DB', 'DELETE_MANUELLER_TAG', payload);
		},
		DELETE_EMPLOYEE_FERIENANSPRUCH: async (payload) => {
			return await sendOffscreenDataMessage('DELETE_DB', 'DELETE_EMPLOYEE_FERIENANSPRUCH', payload);
		},
		DELETE_EMPLOYEE_ARBEITSVERHAELTNIS: async (payload) => {
			return await sendOffscreenDataMessage(
				'DELETE_DB',
				'DELETE_EMPLOYEE_ARBEITSVERHAELTNIS',
				payload
			);
		},
		DELETE_SAP_ZEITNACHWEIS: async (payload) => {
			return await sendOffscreenDataMessage('DELETE_DB', 'DELETE_SAP_ZEITNACHWEIS', payload);
		},
		DELETE_EMPLOYEE_LINIE: async (payload) => {
			return await sendOffscreenDataMessage('DELETE_DB', 'DELETE_EMPLOYEE_LINIE', payload);
		}
	}
});

chrome.runtime.onStartup.addListener(async () => {
	await ensureDbInitialized();
});

chrome.runtime.onInstalled.addListener(async () => {
	await ensureDbInitialized();
});

chrome.webRequest.onBeforeSendHeaders.addListener(
	(details) => {
		if (!details.requestHeaders) {
			return;
		}

		for (const header of details.requestHeaders) {
			if (header.name.toLowerCase() === 'authorization') {
				const authValue = header.value!;

				if (authValue.toLowerCase().startsWith('bearer ')) {
					const token = authValue.substring(7);
					currentToken = token;
					break;
				}
			}
		}
		return { requestHeaders: details.requestHeaders };
	},
	{ urls: TARGET_URLS },
	['requestHeaders']
);
