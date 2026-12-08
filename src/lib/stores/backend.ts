import { writable } from 'svelte/store';
import { sendWorkerMessage } from '$background/messages/messageSender';
import { m } from '@/paraglide/messages';

export type BackendStatus =
	| { phase: 'connecting' }
	| { phase: 'initializing' }
	| { phase: 'ready' }
	| { phase: 'error'; error: string };

/** Verbindung zum Service Worker und Stand der Datenbank-Initialisierung. */
export const backendStatus = writable<BackendStatus>({ phase: 'connecting' });

const RETRY_DELAY_MS = 250;
/** Solange wartet die UI auf den Service Worker, bevor sie aufgibt. */
const CONNECT_TIMEOUT_MS = 15_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Wartet, bis der Service Worker antwortet. Direkt nach dem Laden oder einem
 * Update der Extension ist sein Listener manchmal noch nicht registriert;
 * `sendMessage` wirft dann "Receiving end does not exist".
 */
async function waitForWorker(): Promise<{ dbReady: boolean } | null> {
	const deadline = Date.now() + CONNECT_TIMEOUT_MS;

	while (Date.now() < deadline) {
		try {
			const response = await sendWorkerMessage('PING');
			if (response?.success) {
				return { dbReady: response.dbReady };
			}
		} catch {
			// Worker noch nicht erreichbar -- erneut versuchen.
		}
		await sleep(RETRY_DELAY_MS);
	}

	return null;
}

/**
 * Baut die Verbindung zum Service Worker auf und wartet, bis die Datenbank
 * bereit ist. Liefert `true`, wenn die UI loslegen kann.
 */
export async function connectToBackend(): Promise<boolean> {
	backendStatus.set({ phase: 'connecting' });

	const worker = await waitForWorker();
	if (!worker) {
		backendStatus.set({ phase: 'error', error: m.loading_error_timeout() });
		return false;
	}

	if (!worker.dbReady) {
		backendStatus.set({ phase: 'initializing' });
	}

	try {
		const result = await sendWorkerMessage('WAIT_FOR_DB');
		if (!result?.success) {
			backendStatus.set({ phase: 'error', error: result?.error ?? m.loading_error_unknown() });
			return false;
		}
	} catch (error) {
		backendStatus.set({ phase: 'error', error: String(error) });
		return false;
	}

	backendStatus.set({ phase: 'ready' });
	return true;
}
