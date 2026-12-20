import { aggregateResults, JANUS_ERRORS, JanusError, type RuleResult } from '@janus/core';
import { describe, expect, it } from 'vitest';
import reporter from '../package.json' with { type: 'json' };
import { renderReports } from '../src/index.js';

const passed: RuleResult = { id: 'JANUS-PR-001', status: 'passed' };
const warning: RuleResult = { id: 'JANUS-PR-002', status: 'warning', reason: 'title.length' };
const failed: RuleResult = { id: 'JANUS-BRANCH-002', status: 'failed', reason: 'branch.source' };
const skipped: RuleResult = {
  id: 'JANUS-TAG-001',
  status: 'skipped',
  reason: 'executor.eventNotApplicable',
};

describe('report output', () => {
  it('keeps the reporter private', () => {
    expect(reporter.private).toBe(true);
  });

  it('renders a passing run with a trailing newline in both formats', () => {
    const report = renderReports([passed]);
    expect(report.consoleText).toBe(
      [
        'Janus | ALLOW | passed',
        '1 total, 1 passed, 0 warnings, 0 failed, 0 skipped',
        'Policy failures: 0 | Engine failures: 0',
        '',
        '[PASSED] JANUS-PR-001 - Passed',
        '',
      ].join('\n'),
    );
    expect(report.markdown).toBe(
      [
        '## Janus | ALLOW | passed',
        '',
        '1 total, 1 passed, 0 warnings, 0 failed, 0 skipped',
        '',
        'Policy failures: 0 | Engine failures: 0',
        '',
        '| Rule | Status | Error | Details |',
        '| --- | --- | --- | --- |',
        '| `JANUS-PR-001` | passed | — | Passed |',
        '',
      ].join('\n'),
    );
  });

  it('reports mixed outcomes in execution order with distinct failure counts', () => {
    const results: RuleResult[] = [
      warning,
      failed,
      passed,
      skipped,
      {
        id: 'JANUS-REPO-001',
        status: 'failed',
        reason: 'executor.missingFacts',
        missingFacts: ['files', 'commits'],
        error: JANUS_ERRORS.missingFacts,
      },
    ];
    const report = renderReports(results);
    expect(report.summary).toEqual(aggregateResults(results));
    expect(Object.isFrozen(report)).toBe(true);
    for (const text of [report.consoleText, report.markdown]) {
      expect(text).toContain('BLOCK | failed');
      expect(text).toContain('5 total, 1 passed, 1 warning, 2 failed, 1 skipped');
      expect(text).toContain('Policy failures: 1 | Engine failures: 1');
      expect(text).toContain('JANUS-ERR-INPUT-003');
      expect(text).toContain('commits, files');
      expect(text.match(/JANUS-(?!ERR)[A-Z]+-\d{3}/g)).toEqual(results.map(({ id }) => id));
    }
  });

  it('allows warnings and blocks all-skipped runs with an explanation', () => {
    expect(renderReports([warning]).consoleText).toContain('ALLOW | warning');
    const report = renderReports([skipped]);
    for (const text of [report.consoleText, report.markdown]) {
      expect(text).toContain('BLOCK | skipped');
      expect(text).toContain('No rule ran.');
      expect(text).toContain('does not apply to the event');
    }
  });

  it.each([
    [JANUS_ERRORS.invalidDecision, 'synchronous decision'],
    [JANUS_ERRORS.exception, 'threw an exception'],
    [JANUS_ERRORS.missingFacts, 'Collect all required data'],
    [JANUS_ERRORS.invalidEvent, 'Check the error code'],
  ] as const)('includes the error code and remediation for %j', (error, hint) => {
    const { consoleText, markdown } = renderReports([{ ...failed, error }]);
    for (const text of [consoleText, markdown]) {
      expect(text).toContain(error.code);
      expect(text).toContain(hint);
    }
  });

  it('does not copy arbitrary diagnostic fields into console output or Markdown', () => {
    const payload =
      'private-value\r\n::error::forged\u001b[31m | `x` <img src=x> [x](https://example.org)';
    const report = renderReports([
      { ...failed, reason: payload, actual: payload, expected: payload, suggestion: payload },
      { ...skipped, reason: payload },
      {
        id: 'JANUS-REPO-001',
        status: 'failed',
        reason: payload,
        error: JANUS_ERRORS.missingFacts,
        missingFacts: ['files', payload] as unknown as ['files'],
      },
    ]);
    for (const text of [report.consoleText, report.markdown]) {
      expect(text).not.toMatch(/private-value|::error::|forged|<img|example\.org/);
      expect(text).not.toContain('\u001b');
      expect(text).toContain('missing data (files)');
    }
    const rows = report.markdown.split('\n').filter((line) => line.startsWith('|'));
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row.split('|')).toHaveLength(6);
  });

  it('rejects invalid input before returning a report', () => {
    expect(() => renderReports([])).toThrow(JanusError);
    expect(() => renderReports([passed, passed])).toThrow(JanusError);
  });
});
