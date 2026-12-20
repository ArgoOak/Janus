import {
  aggregateResults,
  executeRules,
  getPullRequestOrigin,
  JANUS_ERRORS,
  JanusError,
  RuleRegistry,
  type PullRequestEvent,
  type Rule,
  type RuleResult,
} from '@janus/core';
import { formatDiagnostic, renderReports } from '@janus/reporter';
import { describe, expect, it, vi } from 'vitest';

const target = {
  name: 'develop',
  repository: { id: '101', fullName: 'example/demo' },
  sha: 'a'.repeat(40),
};
const source = { ...target, name: 'test/sample', sha: 'b'.repeat(40) };
const event: PullRequestEvent = {
  kind: 'pull_request',
  number: 1,
  title: 'private-title\n::error::sample',
  source,
  target,
};
const fork = {
  ...event,
  source: { ...source, repository: { ...source.repository, id: '102' } },
};

type Config = { strict: boolean };
const config = { strict: true };
const origin: Rule<Config> = {
  id: 'JANUS-PR-001',
  name: 'Sample origin check',
  events: ['pull_request'],
  evaluate: ({ event, config }) => {
    if (event.kind !== 'pull_request') throw new Error('Unexpected event');
    if (getPullRequestOrigin(event) === 'same-repository') return { status: 'passed' };
    return {
      status: config.strict ? 'failed' : 'warning',
      reason: 'sample.origin',
      actual: event.title,
    };
  },
};
const files: Rule<Config> = {
  id: 'JANUS-REPO-001',
  name: 'Sample file check',
  events: ['pull_request'],
  requires: ['files'],
  evaluate: () => ({ status: 'passed' }),
};
const registry = new RuleRegistry([origin, files]);

function checkReports(results: readonly RuleResult[]) {
  const summary = aggregateResults(results);
  const en = renderReports(results);
  const zh = renderReports(results, 'zh-CN');
  for (const report of [en, zh]) {
    expect(report.summary).toEqual(summary);
    for (const output of [report.consoleText, report.markdown]) {
      expect(output.match(/JANUS-[A-Z]+-\d{3}/g)).toEqual(results.map(({ id }) => id));
      expect(output).not.toMatch(/private-title|::error::|private-exception/);
    }
  }
  return { summary, en, zh };
}

describe('core and reporter integration', () => {
  it.each([
    { strict: false, status: 'warning', allow: true },
    { strict: true, status: 'failed', allow: false },
  ])('applies the resolved config to a fork with strict=$strict', ({ strict, status, allow }) => {
    const results = executeRules(registry, { event: fork, config: { strict } }, [origin.id]);
    expect(results).toMatchObject([{ id: origin.id, status, actual: event.title }]);
    const { summary, en, zh } = checkReports(results);
    expect(summary).toMatchObject({ total: 1, status, canProceed: allow, engineFailures: 0 });
    expect(en.consoleText).toContain(allow ? 'ALLOW' : 'BLOCK');
    expect(zh.markdown).toContain(allow ? '放行' : '阻断');
  });

  it('blocks missing facts and accepts a collected empty list on retry', () => {
    const missing = checkReports(executeRules(registry, { event, config }));
    expect(missing.summary).toMatchObject({
      canProceed: false,
      engineFailures: 1,
      policyFailures: 0,
    });
    expect(missing.en.consoleText).toContain(JANUS_ERRORS.missingFacts.code);
    expect(missing.zh.markdown).toContain('文件清单');

    const retry = checkReports(executeRules(registry, { event, config, facts: { files: [] } }));
    expect(retry.summary).toMatchObject({ canProceed: true, counts: { passed: 2 } });
    expect(retry.zh.markdown).not.toContain(JANUS_ERRORS.missingFacts.code);
  });

  it('isolates an exception and still reports a policy failure and a pass in registry order', () => {
    const broken: Rule<Config> = {
      ...origin,
      id: 'JANUS-PR-002',
      evaluate: () => {
        throw new Error('private-exception');
      },
    };
    const results = executeRules(
      new RuleRegistry([broken, origin, files]),
      { event: fork, config, facts: { files: [] } },
      [files.id, origin.id, broken.id],
    );
    expect(results).toMatchObject([
      { id: broken.id, error: JANUS_ERRORS.exception },
      { id: origin.id, status: 'failed' },
      { id: files.id, status: 'passed' },
    ]);
    const { summary, en, zh } = checkReports(results);
    expect(summary).toMatchObject({ canProceed: false, engineFailures: 1, policyFailures: 1 });
    for (const output of [en.consoleText, en.markdown, zh.consoleText, zh.markdown]) {
      expect(output).toContain(JANUS_ERRORS.exception.code);
    }
    expect(zh.consoleText).toContain(formatDiagnostic(JANUS_ERRORS.exception.code, 'zh-CN'));
  });

  it('explains why an unrelated event blocks without requiring PR facts', () => {
    const results = executeRules(registry, { event: { kind: 'branch', source, target }, config });
    for (const result of results) {
      expect(result).toMatchObject({ status: 'skipped', reason: 'executor.eventNotApplicable' });
    }
    const { summary, en, zh } = checkReports(results);
    expect(summary).toMatchObject({ canProceed: false, counts: { skipped: 2 }, engineFailures: 0 });
    expect(en.markdown).toContain('No rule ran');
    expect(zh.consoleText).toContain('这条规则不适用于当前事件');
  });

  it.each([
    { duplicate: true, error: JANUS_ERRORS.duplicateRuleId, message: '规则编号重复' },
    { duplicate: false, error: JANUS_ERRORS.unknownRule, message: '未注册的规则' },
  ])('localizes $error.code before any evaluation', ({ duplicate, error, message }) => {
    const evaluate = vi.fn(origin.evaluate);
    const rule = { ...origin, evaluate };
    try {
      const rules = new RuleRegistry(duplicate ? [rule, rule] : [rule]);
      executeRules(rules, { event, config }, [rule.id, 'JANUS-PR-999']);
      expect.fail('Expected preflight to reject the input');
    } catch (caught) {
      if (!(caught instanceof JanusError)) throw caught;
      expect(caught.code).toBe(error.code);
      expect(formatDiagnostic(caught.code, 'zh-CN')).toContain(message);
    }
    expect(evaluate).not.toHaveBeenCalled();
  });
});
