import type {
	AccountId,
	FerienChargeAccount,
	ProjectionRule,
	TourRow
} from '$background/caluclations/types';

export interface RuleContext {
	ferienChargeTargets: Map<number, FerienChargeAccount>;
	/** Pro Abwesenheitstag die Konten, die gekuerzt werden; auch mehrere. */
	kuerzungenChargeTargets: Map<number, AccountId[]>;
	anzahlFerienAnspruchInTagen: number;
	year: number;
}

export interface ProjectionRuleDefinition {
	name: string;
	matches: (tour: TourRow, ctx: RuleContext) => boolean;
	/** Mehrere Ergebnisse, wenn ein Tag mehrere Konten belastet (z. B. RT- und CT-Kuerzung). */
	apply: (tour: TourRow, ctx: RuleContext) => RuleOutcome | RuleOutcome[];
}

export type RuleOutcome =
	| { kind: 'apply'; accountId: AccountId; rule: ProjectionRule; delta: number }
	| { kind: 'ignore'; reason: string };

export interface CalculationLogEntry {
	date: string;
	tourLabel: string;
	outcome: RuleOutcome;
}
