import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry, type JanusEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { branchNameRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';
import { classifyBranch } from '../src/branch-name.js';

const defaults = resolveConfig(undefined);
const registry = new RuleRegistry([branchNameRule]);
const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'develop',
  sha: 'a'.repeat(40),
};

function check(name: string, config = defaults) {
  const source = { ...target, name, sha: 'b'.repeat(40) };
  return executeRules(registry, { event: { kind: 'branch', source, target }, config });
}

describe('A01 branch names', () => {
  it.each([
    ['master', 'production'],
    ['develop', 'integration'],
    ['feature/add-2-tests', 'task'],
    ['fix/1', 'task'],
    ['refactor/api', 'task'],
    ['docs/guide', 'task'],
    ['test/task-12', 'task'],
    ['perf/a', 'task'],
    ['build/x64', 'task'],
    ['ci/check', 'task'],
    ['chore/cleanup', 'task'],
    ['spike/idea-1', 'spike'],
    ['release/0.10.2', 'release'],
    ['hotfix/1.0.0', 'hotfix'],
  ] as const)('recognizes %s as %s', (name, kind) => {
    expect(classifyBranch(name, defaults.branches)).toBe(kind);
    expect(check(name)).toEqual([{ id: 'JANUS-BRANCH-001', status: 'passed' }]);
  });

  it.each([
    '',
    'main',
    'dev',
    'MASTER',
    'fix',
    '/fix',
    'misc/a',
    'feature/',
    'feature/owner/task',
    'refs/heads/feature/a',
    'Fix/foo',
    'fix/A',
    'fix/a_b',
    'fix/a.b',
    'fix/a b',
    'fix/任务',
    'fix/-x',
    'fix/x-',
    'fix/a--b',
    'fix/x\n',
    'fix/x\0',
    'spike/a/b',
    'spike/-bad',
    'release/1.2',
    'hotfix/1.2.3.4',
    'release/01.2.3',
    'release/1.02.3',
    'hotfix/1.2.03',
    'release/v1.2.3',
    'release/1.0.0-rc.1',
    'hotfix/1.0.0+build',
    'release/1.2.3/x',
  ])('rejects %j as a policy violation', (name) => {
    expect(check(name)).toEqual([
      { id: 'JANUS-BRANCH-001', status: 'failed', reason: 'branchName.invalid' },
    ]);
  });

  it('does not coerce a malformed source name', () => {
    expect(check(['master'] as unknown as string)[0]).toMatchObject({
      status: 'failed',
      reason: 'branchName.invalid',
    });
  });

  it.each([13, 100, 120])('counts the entire name at a limit of %i', (maxLength) => {
    const config = resolveConfig({ version: 1, branches: { maxLength } });
    const exact = 'fix/' + 'x'.repeat(maxLength - 4);
    expect(check(exact, config)[0]?.status).toBe('passed');
    expect(check(exact + 'x', config)[0]).toMatchObject({
      status: 'failed',
      reason: 'branchName.tooLong',
    });
  });

  it('applies the same limit to version branches even with A05 disabled', () => {
    const config = resolveConfig({
      version: 1,
      branches: { maxLength: 13 },
      checks: { version: false },
    });
    expect(check('release/0.0.0', config)[0]?.status).toBe('passed');
    expect(check('release/10.0.0', config)[0]).toMatchObject({ reason: 'branchName.tooLong' });
    expect(check('hotfix/01.0.0', config)[0]).toMatchObject({ reason: 'branchName.invalid' });
  });

  it('replaces defaults and matches configured long-lived names exactly', () => {
    const config = resolveConfig({
      version: 1,
      branches: { production: 'stable/main', integration: 'Next', taskTypes: ['ui-fix'] },
    });
    for (const name of [
      'stable/main',
      'Next',
      'ui-fix/a-2',
      'spike/x',
      'release/1.2.3',
      'hotfix/1.0.0',
    ]) {
      expect(check(name, config)[0]?.status).toBe('passed');
    }
    for (const name of ['master', 'develop', 'stable/main/x', 'next', 'fix/x', 'ui-fix/team/a']) {
      expect(check(name, config)[0]?.status).toBe('failed');
    }
  });

  it('checks the PR source independently of its valid target name', () => {
    const event = {
      kind: 'pull_request',
      target,
      source: { ...target, name: 'fix/private_value' },
      number: 1,
      title: 'Example',
    } as const;
    const results = executeRules(registry, { event, config: defaults });
    for (const [locale, hint] of [
      ['en', 'lowercase'],
      ['zh-CN', '小写'],
    ] as const) {
      const report = renderReports(results, locale);
      expect(report.summary).toMatchObject({
        canProceed: false,
        policyFailures: 1,
        engineFailures: 0,
      });
      for (const text of [report.consoleText, report.markdown]) {
        expect(text).toContain(hint);
        expect(text).not.toContain('private_value');
      }
    }
  });

  it('explains the configured length limit in both languages', () => {
    const results = check('fix/' + 'x'.repeat(97));
    for (const locale of ['en', 'zh-CN'] as const) {
      expect(renderReports(results, locale).markdown).toContain('branches.maxLength');
    }
  });

  it('keeps a disabled check distinct from a pass', () => {
    const config = resolveConfig({ version: 1, checks: { branchName: false } });
    const results = check('bad', config);
    expect(results[0]).toMatchObject({ status: 'skipped', reason: 'branchName.disabled' });
    expect(renderReports(results).summary.canProceed).toBe(false);
    expect(renderReports(results).consoleText).toContain('disabled');
    expect(renderReports(results, 'zh-CN').markdown).toContain('已关闭');
  });

  it('does not evaluate tag or release names as branch names', () => {
    const tag = { name: 'v1.0.0', commitSha: target.sha, annotated: true };
    const events: JanusEvent[] = [
      { kind: 'tag', target, tag },
      { kind: 'release', target, tag, version: '1.0.0' },
    ];
    for (const event of events) {
      const input = { event, config: defaults };
      const skipped = { status: 'skipped', reason: 'executor.eventNotApplicable' };
      expect(branchNameRule.evaluate(input)).toEqual(skipped);
      expect(executeRules(registry, input)[0]).toMatchObject(skipped);
    }
  });

  it('accepts a valid PR name without making a source policy decision', () => {
    const source = { ...target, name: 'feature/task', sha: 'b'.repeat(40) };
    const event = { kind: 'pull_request', source, target, number: 1, title: 'Example' } as const;
    const results = executeRules(registry, { event, config: defaults });
    expect(results).toEqual([{ id: 'JANUS-BRANCH-001', status: 'passed' }]);
    expect(renderReports(results).summary.canProceed).toBe(true);
  });

  it('keeps unknown reasons private even for a recognized rule ID', () => {
    const report = renderReports([
      { id: 'JANUS-BRANCH-001', status: 'failed', reason: 'private-reason' },
    ]);
    expect(report.consoleText).toContain('policy violation');
    expect(report.markdown).not.toContain('private-reason');
  });
});
