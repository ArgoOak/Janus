import { JANUS_ERRORS, JanusError } from './errors.js';
import type { RuleResult } from './executor.js';
import { isRuleId } from './rule.js';

type Status = RuleResult['status'];

/** Summary of a single execution. Failure counts split the failed total by cause. */
export interface ResultSummary {
  readonly total: number;
  readonly counts: Readonly<Record<Status, number>>;
  readonly policyFailures: number;
  readonly engineFailures: number;
  readonly status: Status;
  readonly canProceed: boolean;
}

const errorCatalog = Object.values(JANUS_ERRORS);

function validateResult(result: RuleResult): void {
  if (!isRuleId(result?.id)) {
    throw new JanusError(JANUS_ERRORS.invalidResults, 'Expected a valid rule ID for every result.');
  }
  const { status, error, missingFacts } = result;
  if (status !== 'passed' && status !== 'warning' && status !== 'failed' && status !== 'skipped') {
    throw new JanusError(JANUS_ERRORS.invalidResults, 'Unexpected rule status.');
  }
  if (status !== 'passed' && (typeof result.reason !== 'string' || !result.reason.trim())) {
    throw new JanusError(
      JANUS_ERRORS.invalidResults,
      'Expected a non-empty reason for this status.',
    );
  }
  if (
    error !== undefined &&
    (status !== 'failed' ||
      !errorCatalog.some(
        ({ code, category }) => code === error?.code && category === error.category,
      ))
  ) {
    throw new JanusError(JANUS_ERRORS.invalidResults, 'Inconsistent rule error metadata.');
  }
  if (missingFacts !== undefined && error?.code !== JANUS_ERRORS.missingFacts.code) {
    throw new JanusError(JANUS_ERRORS.invalidResults, 'Unexpected missing facts on a rule result.');
  }
}

function overallStatus(counts: ResultSummary['counts']): Status {
  if (counts.failed > 0) return 'failed';
  if (counts.warning > 0) return 'warning';
  if (counts.passed > 0) return 'passed';
  return 'skipped';
}

/** Aggregate one complete executeRules output without retaining any diagnostic payload. */
export function aggregateResults(results: readonly RuleResult[]): ResultSummary {
  if (!Array.isArray(results) || !results.length) {
    throw new JanusError(JANUS_ERRORS.invalidResults, 'Expected a non-empty list of rule results.');
  }

  const seen = new Set<string>();
  const counts: Record<Status, number> = { passed: 0, warning: 0, failed: 0, skipped: 0 };
  let engineFailures = 0;
  for (const result of results as readonly RuleResult[]) {
    validateResult(result);
    if (seen.has(result.id)) {
      throw new JanusError(JANUS_ERRORS.duplicateResult, `Duplicate result for ${result.id}.`);
    }
    seen.add(result.id);
    counts[result.status]++;
    if (result.error !== undefined) engineFailures++;
  }

  const status = overallStatus(counts);
  return Object.freeze({
    total: results.length,
    counts: Object.freeze(counts),
    policyFailures: counts.failed - engineFailures,
    engineFailures,
    status,
    canProceed: status === 'passed' || status === 'warning',
  });
}
