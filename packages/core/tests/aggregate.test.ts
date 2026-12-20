import { describe, expect, it } from 'vitest';
import {
  aggregateResults,
  executeRules,
  JANUS_ERRORS,
  JanusError,
  RuleRegistry,
  type RuleResult,
} from '../src/index.js';

const passed: RuleResult = { id: 'JANUS-BRANCH-001', status: 'passed' };
const warning: RuleResult = { id: 'JANUS-PR-001', status: 'warning', reason: 'title.length' };
const rejected: RuleResult = { id: 'JANUS-PR-002', status: 'failed', reason: 'title.invalid' };
const skipped: RuleResult = {
  id: 'JANUS-TAG-001',
  status: 'skipped',
  reason: 'executor.eventNotApplicable',
};

describe('result aggregation', () => {
  it.each([
    { results: [passed], status: 'passed', canProceed: true },
    { results: [passed, skipped], status: 'passed', canProceed: true },
    { results: [warning], status: 'warning', canProceed: true },
    { results: [skipped, warning, passed], status: 'warning', canProceed: true },
    { results: [rejected, warning, skipped, passed], status: 'failed', canProceed: false },
    {
      results: [skipped, { ...skipped, id: 'JANUS-TAG-002' }],
      status: 'skipped',
      canProceed: false,
    },
  ] as const)('reports $status for $results', ({ results, status, canProceed }) => {
    const summary = aggregateResults(results);
    expect(summary).toMatchObject({ total: results.length, status, canProceed });
    expect(aggregateResults([...results].reverse())).toEqual(summary);
    for (const [key, count] of Object.entries(summary.counts)) {
      expect(count).toBe(results.filter((result) => result.status === key).length);
    }
  });

  it('counts policy and engine failures exactly once without retaining input details', () => {
    const registry = new RuleRegistry<{ strict: boolean }>([
      {
        id: 'JANUS-PR-001',
        name: 'Title',
        events: ['pull_request'],
        evaluate: () => ({ status: 'failed', reason: 'title.invalid', actual: 'private title' }),
      },
      {
        id: 'JANUS-REPO-001',
        name: 'Files',
        events: ['pull_request'],
        requires: ['files'],
        evaluate: () => ({ status: 'passed' }),
      },
      {
        id: 'JANUS-PR-002',
        name: 'Metadata',
        events: ['pull_request'],
        evaluate: () => {
          throw new Error('private error');
        },
      },
      { id: 'JANUS-TAG-001', name: 'Tag', events: ['tag'], evaluate: () => ({ status: 'passed' }) },
    ]);
    const target = {
      repository: { id: '1', fullName: 'example/demo' },
      name: 'develop',
      sha: 'a'.repeat(40),
    };
    const results = executeRules(registry, {
      config: { strict: true },
      event: {
        kind: 'pull_request',
        target,
        source: { ...target, name: 'fix/demo', sha: 'b'.repeat(40) },
        number: 1,
        title: 'private title',
      },
    });
    const summary = aggregateResults(results);
    expect(summary).toEqual({
      total: 4,
      counts: { passed: 0, failed: 3, warning: 0, skipped: 1 },
      engineFailures: 2,
      policyFailures: 1,
      status: 'failed',
      canProceed: false,
    });
    expect(aggregateResults(structuredClone(results))).toEqual(summary);
  });

  it('keeps the summary immutable and independent of the original array', () => {
    const results = [passed, warning];
    const summary = aggregateResults(results);
    expect(results).toEqual([passed, warning]);
    results.pop();
    expect(summary.total).toBe(2);
    expect(summary.counts.warning).toBe(1);
    expect(Object.isFrozen(summary)).toBe(true);
    expect(Object.isFrozen(summary.counts)).toBe(true);
  });

  it('blocks even a single engine failure', () => {
    expect(
      aggregateResults([
        { ...rejected, reason: 'executor.exception', error: JANUS_ERRORS.exception },
      ]),
    ).toMatchObject({
      status: 'failed',
      canProceed: false,
      policyFailures: 0,
      engineFailures: 1,
    });
  });

  it('rejects conflicting results with the same rule ID', () => {
    expect(() => aggregateResults([passed, { ...rejected, id: passed.id }])).toThrow(
      expect.objectContaining(JANUS_ERRORS.duplicateResult),
    );
  });

  it.each([
    { data: null },
    { data: [] },
    { data: [null] },
    { data: [{ ...passed, id: 'bad' }] },
    { data: [{ ...passed, status: 'unknown' }] },
    { data: [{ ...skipped, reason: ' ' }] },
    { data: [{ ...rejected, reason: undefined }] },
    { data: [{ ...passed, error: JANUS_ERRORS.exception }] },
    { data: [{ ...rejected, error: null }] },
    { data: [{ ...rejected, error: { ...JANUS_ERRORS.exception, category: 'INPUT' } }] },
    { data: [{ ...warning, missingFacts: ['files'] }] },
  ])('rejects invalid result data $data', ({ data }) => {
    const aggregate = () => aggregateResults(data as unknown as readonly RuleResult[]);
    expect(aggregate).toThrow(JanusError);
    expect(aggregate).toThrow(expect.objectContaining(JANUS_ERRORS.invalidResults));
  });
});
