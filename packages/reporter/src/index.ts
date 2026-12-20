import {
  aggregateResults,
  JANUS_ERRORS,
  type JanusFacts,
  type ResultSummary,
  type RuleResult,
} from '@janus/core';

export interface Reports {
  readonly summary: ResultSummary;
  readonly consoleText: string;
  readonly markdown: string;
}

const factNames = ['commits', 'files', 'versions'] as const satisfies readonly (keyof JanusFacts)[];

/** Only render validated identifiers and fixed text. Rule payloads may contain private input. */
function detail(result: RuleResult): string {
  if (result.error) {
    switch (result.error.code) {
      case JANUS_ERRORS.missingFacts.code: {
        const missing = result.missingFacts;
        const names = Array.isArray(missing)
          ? factNames.filter((key) => missing.includes(key))
          : [];
        return names.length
          ? `Collect the missing data (${names.join(', ')}) and retry.`
          : 'Collect all required data and retry.';
      }
      case JANUS_ERRORS.invalidDecision.code:
        return 'Check that the rule returns a valid synchronous decision.';
      case JANUS_ERRORS.exception.code:
        return 'The rule threw an exception. Review its implementation.';
      default:
        return 'Check the error code and retry.';
    }
  }

  switch (result.status) {
    case 'passed':
      return 'Passed';
    case 'warning':
      return 'Review this rule before proceeding.';
    case 'failed':
      return 'Resolve the policy violation and retry.';
    case 'skipped':
      return result.reason === 'executor.eventNotApplicable'
        ? 'This rule does not apply to the event.'
        : 'The rule reported that it does not apply.';
  }
}

/** Build both reports from the same complete execution, without writing to any output stream. */
export function renderReports(results: readonly RuleResult[]): Reports {
  const summary = aggregateResults(results);
  const { total, status, canProceed, counts, policyFailures, engineFailures } = summary;
  const headline = `Janus | ${canProceed ? 'ALLOW' : 'BLOCK'} | ${status}`;
  const totals = `${total} total, ${counts.passed} passed, ${counts.warning} warning${counts.warning === 1 ? '' : 's'}, ${counts.failed} failed, ${counts.skipped} skipped`;
  const failures = `Policy failures: ${policyFailures} | Engine failures: ${engineFailures}`;
  const lines = [headline, totals, failures];
  const markdown = [`## ${headline}`, '', totals, '', failures];
  if (status === 'skipped') {
    const notice = 'No rule ran. Check the event and rule selection.';
    lines.push(notice);
    markdown.push('', notice);
  }
  lines.push('');
  markdown.push('', '| Rule | Status | Error | Details |', '| --- | --- | --- | --- |');

  for (const result of results) {
    const { id, status: state, error } = result;
    const message = detail(result);
    const code = error ? ` [${error.code}]` : '';
    lines.push(`[${state.toUpperCase()}] ${id}${code} - ${message}`);
    markdown.push(
      `| \`${id}\` | ${state} | ${error ? '`' + error.code + '`' : '—'} | ${message} |`,
    );
  }

  return Object.freeze({
    summary,
    consoleText: lines.join('\n') + '\n',
    markdown: markdown.join('\n') + '\n',
  });
}
