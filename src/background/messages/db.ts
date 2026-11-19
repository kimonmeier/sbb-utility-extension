import type { CalculationLogEntry } from '$background/caluclations/rules/types';
import type { AccountId } from '$background/caluclations/types';
import type { LinienZuweisungQuelle } from '$background/db/schema';
import type { SopreDepot, SopreTourType } from '$background/api/types/sopretypes';
import type { FehlenderTag, ManuellerTag } from '$background/db/manuelleTage';
import type { AppMode, AppModeSettings } from '$background/db/appSettings';
import type { GlzMonat } from '$background/caluclations/glz/glz';
import type { GlzEingaben, ImportierterMonat } from '$background/caluclations/glz/store';
import type { ZeitnachweisMonat } from '$background/caluclations/glz/zeitnachweis';

type QueryRequest = {
	GET_APP_MODE: {
		payload: undefined;
		response: { success: boolean; settings?: AppModeSettings; error?: string };
	};
	GET_EPMLOYEES: {
		payload: undefined;
		response: {
			success: boolean;
			employees?: { id: string; name: string; employeeIdentification: string; depot: SopreDepot }[];
			error?: string;
		};
	};
	GET_EMPLOYEE_BY_ID: {
		payload: { employeeId: string };
		response: {
			success: boolean;
			employee?: { id: string; name: string; employeeIdentification: string };
			error?: string;
		};
	};
	GET_TOUREN: {
		payload: undefined;
		response: { success: boolean; touren?: { id: string; name: string }[]; error?: string };
	};
	GET_EMPLOYEE_FERIENANSPRUCH: {
		payload: { employeeId: string };
		response: {
			success: boolean;
			ferienanspruch?: { id: string; jahr: number; ferienAnspruchInTagen: number }[];
			error?: string;
		};
	};
	GET_JAHRESTOURENPLAENE: {
		payload: { jahr: number; employeeId: string };
		response: {
			success: boolean;
			plaene?: {
				id: string;
				depot: string;
				gruppe: string;
				wochenschema: string;
				jahr: number;
				gueltigVon: string;
				gueltigBis: string;
				zyklusLaenge: number;
			}[];
			error?: string;
		};
	};
	GET_EMPLOYEE_LINIE: {
		payload: { employeeId: string };
		response: {
			success: boolean;
			zuweisungen?: {
				id: string;
				jahr: number;
				planId: string;
				gruppe: string;
				zyklusLaenge: number;
				linie: number;
				quelle: LinienZuweisungQuelle;
				trefferquote: number | null;
			}[];
			error?: string;
		};
	};
	GET_EMPLOYEE_GLZ_EINGABEN: {
		payload: { employeeId: string; jahr: number };
		response: {
			success: boolean;
			eingaben?: GlzEingaben;
			vorschlagUebertragMinuten?: number | null;
			importierteMonate?: ImportierterMonat[];
			error?: string;
		};
	};
	GET_EMPLOYEE_LINIEN_BEWERTUNG: {
		payload: { employeeId: string; jahr: number };
		response: {
			success: boolean;
			bewertungen?: {
				gruppe: string;
				planId: string;
				erkannt: boolean;
				linie: number | null;
				trefferquote: number;
				bewertbareTage: number;
				grund: string | null;
			}[];
			error?: string;
		};
	};
	GET_EMPLOYEE_ARBEITSVERHAELTNIS: {
		payload: { employeeId: string };
		response: {
			success: boolean;
			arbeitsverhaeltnisse?: { id: string; von: Date; bis: Date | null; pensumProzent: number }[];
			error?: string;
		};
	};
	GET_FEHLENDE_TAGE: {
		payload: { employeeId: string; jahr: number };
		response: {
			success: boolean;
			fehlend?: FehlenderTag[];
			manuell?: ManuellerTag[];
			error?: string;
		};
	};
	GET_VERFUEGBARE_JAHRE: {
		payload: undefined;
		response: { success: boolean; jahre?: number[]; error?: string };
	};
	GET_ALL_EMPLOYEE_CALUCULATION: {
		payload: { year: number };
		response: {
			success: boolean;
			calculations?: {
				id: string;
				name: string;
				employeeId: string;
				ruhetage: number;
				kompensationstage: number;
				ferien: number;
				logs: CalculationLogEntry[];
			}[];
			error?: string;
		};
	};
	GET_EMPLOYEE_CALUCULATION: {
		payload: { employeeId: string; year?: number };
		response: {
			success: boolean;
			calculation?: {
				year: number;
				scores: { ferien: number; kompensationstage: number; ruhetage: number };
				soll: { ruhetage: number; kompensationstage: number };
				geplant: { ruhetage: number; kompensationstage: number };
				hochgerechnet: { ruhetage: number; kompensationstage: number; daten: string[] };
				ferienAnteil: { ruhetage: number; kompensationstage: number };
				kuerzungen: { ruhetage: number; kompensationstage: number; ferien: number };
				glz: {
					uebertragMinuten: number;
					monate: GlzMonat[];
					endsaldoMinuten: number;
					monateOhneSoll: number[];
				};
				aktuell: Partial<Record<AccountId, number>>;
				log: CalculationLogEntry[];
			};
			error?: string;
		};
	};
};

type QueryRequestType = keyof QueryRequest;

export type QueryMessage = {
	[T in QueryRequestType]: {
		dbType: T;
		payload: QueryRequest[T]['payload'];
		response: QueryRequest[T]['response'];
	};
}[QueryRequestType];

type PostCommandRequest = {
	SET_APP_MODE: {
		/**
		 * Im Einzelnutzer-Modus entweder einen vorhandenen Mitarbeiter als eigene
		 * Person waehlen (selfEmployeeId) oder sich neu erfassen (neuerMitarbeiter).
		 */
		payload: {
			mode: AppMode;
			selfEmployeeId?: string;
			neuerMitarbeiter?: { name: string; employeeIdentification: string; depot: SopreDepot };
		};
		response: { success: boolean; settings?: AppModeSettings; error?: string };
	};
	INSERT_EMPLOYEE: {
		payload: { name: string; employeeIdentification: string; depot: SopreDepot };
		response: { success: boolean; error?: string };
	};
	UPSERT_MANUELLER_TAG: {
		/** Eine Tour mit tourNumber, sonst ein Kuerzel wie RT, CT oder Ferien. */
		payload: {
			employeeId: string;
			dateKey: string;
			abkuerzung: SopreTourType | null;
			tourNumber: number | null;
		};
		response: { success: boolean; error?: string };
	};
	UPSERT_EMPLOYEE_FERIENANSPRUCH: {
		payload: { employeeId: string; jahr: number; ferienAnspruchInTagen: number };
		response: { success: boolean; error?: string };
	};
	INSERT_EMPLOYEE_ARBEITSVERHAELTNIS: {
		payload: { employeeId: string; von: Date; pensumProzent: number };
		response: { success: boolean; error?: string };
	};
	UPSERT_EMPLOYEE_GLZ_EINGABEN: {
		payload: { employeeId: string; jahr: number } & GlzEingaben;
		response: { success: boolean; error?: string };
	};
	UPSERT_EMPLOYEE_LINIE: {
		payload: { employeeId: string; jahr: number; planId: string; linie: number };
		response: { success: boolean; error?: string };
	};
	IMPORT_SAP_ZEITNACHWEIS: {
		payload: { employeeId: string; monate: ZeitnachweisMonat[] };
		response: { success: boolean; error?: string };
	};
	IMPORT_JAHRESTOURENPLAN: {
		payload: { json: string };
		response: { success: boolean; gruppen?: number; error?: string };
	};
};

type PostCommandRequestType = keyof PostCommandRequest;

export type PostCommandMessage = {
	[T in PostCommandRequestType]: {
		dbType: T;
		payload: PostCommandRequest[T]['payload'];
		response: PostCommandRequest[T]['response'];
	};
}[PostCommandRequestType];

type DeleteCommandRequest = {
	DELETE_EMPLOYEE: {
		payload: { employeeId: string };
		response: { success: boolean; error?: string };
	};
	DELETE_MANUELLER_TAG: {
		payload: { id: string };
		response: { success: boolean; error?: string };
	};
	DELETE_EMPLOYEE_FERIENANSPRUCH: {
		payload: { id: string };
		response: { success: boolean; error?: string };
	};
	DELETE_EMPLOYEE_ARBEITSVERHAELTNIS: {
		payload: { id: string };
		response: { success: boolean; error?: string };
	};
	DELETE_SAP_ZEITNACHWEIS: {
		payload: { employeeId: string; jahr: number; monat: number };
		response: { success: boolean; error?: string };
	};
	DELETE_EMPLOYEE_LINIE: {
		payload: { id: string };
		response: { success: boolean; error?: string };
	};
};

type DeleteCommandRequestType = keyof DeleteCommandRequest;

export type DeleteCommandMessage = {
	[T in DeleteCommandRequestType]: {
		dbType: T;
		payload: DeleteCommandRequest[T]['payload'];
		response: DeleteCommandRequest[T]['response'];
	};
}[DeleteCommandRequestType];
