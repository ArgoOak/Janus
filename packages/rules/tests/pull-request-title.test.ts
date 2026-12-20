import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry, type PullRequestEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { branchNameRule, pullRequestSourceRule, pullRequestTitleRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const config = resolveConfig(undefined);
const registry = new RuleRegistry([pullRequestTitleRule]);
const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'develop',
  sha: 'a'.repeat(40),
};
const source = { ...target, name: 'fix/example', sha: 'b'.repeat(40) };

function pr(title: string): PullRequestEvent {
  return { kind: 'pull_request', number: 1, title, source, target };
}

function check(title: string, settings = config) {
  return executeRules(registry, { event: pr(title), config: settings });
}

describe('A03 pull request title', () => {
  it.each([
    'feat: add a check',
    'fix(ui): 修复标题显示',
    'docs(说明): update the guide',
    'style: format',
    'refactor!: replace legacy events',
    'perf(core)!: 加快加载',
    'test: cover a: b',
    'build: update toolchain',
    'ci: run checks',
    'chore: tidy',
    'revert: revert "feat: parser"',
    'release: 1.2.0',
    'hotfix: 紧急修复',
  ])('accepts %s', (title) => {
    expect(check(title)).toEqual([{ id: 'JANUS-PR-001', status: 'passed' }]);
  });

  it.each([
    '',
    'fix',
    'fix:',
    'fix: ',
    'fix:   ',
    'fix: \u200b',
    'fix:　说明',
    'fix:  double',
    'fix: trailing ',
    ' fix: title',
    'fix : title',
    'Fix: title',
    'fix： 标题',
    'fix:标题',
    'fix(): title',
    'fix( ): title',
    'fix(\u200b): title',
    'fix( ui): title',
    'fix(ui ): title',
    'fix((ui)): title',
    'fix(ui: title',
    'fix(ui) : title',
    'fix!(ui): title',
    'fix!!: title',
    'fix: a\nb',
    'fix: a\r',
    'fix: a\tb',
    'fix(u\0i): title',
    'fix: a\u2028b',
    'fix: a\u2029b',
  ])('rejects malformed input %j', (title) => {
    expect(check(title)).toEqual([
      { id: 'JANUS-PR-001', status: 'failed', reason: 'pullRequestTitle.invalid' },
    ]);
  });

  it('rejects a non-string value without coercion', () => {
    expect(check(['fix: title'] as unknown as string)[0]).toMatchObject({
      reason: 'pullRequestTitle.invalid',
    });
  });

  it('replaces the default types with the target list', () => {
    const settings = resolveConfig({ version: 1, messages: { types: ['ui-fix', 'api2'] } });
    expect(check('ui-fix(view)!: 更新', settings)[0]?.status).toBe('passed');
    expect(check('api2: update', settings)[0]?.status).toBe('passed');
    expect(check('fix: update', settings)[0]).toMatchObject({ reason: 'pullRequestTitle.type' });
    expect(check('api2: update')[0]).toMatchObject({ reason: 'pullRequestTitle.type' });
  });

  it.each(['x', '测', '🛰'])('counts the full title in Unicode code points using %s', (char) => {
    const prefix = 'feat(api)!: ';
    const title = prefix + char.repeat(100 - prefix.length);
    expect(check(title)[0]?.status).toBe('passed');
    expect(check(title + char)[0]).toMatchObject({ reason: 'pullRequestTitle.tooLong' });
  });

  it('applies the configured limit to prefix, scope, breaking marker and description', () => {
    const settings = resolveConfig({ version: 1, messages: { types: ['fix'], titleMaxLength: 6 } });
    expect(check('fix: 修', settings)[0]?.status).toBe('passed');
    for (const title of ['fix!: 修', 'fix(x): 修', 'fix: 修复']) {
      expect(check(title, settings)[0]).toMatchObject({ reason: 'pullRequestTitle.tooLong' });
    }
  });

  it.each(['Relaxed', 'Strict'] as const)(
    'blocks bad PR titles in %s commit mode',
    (commitMode) => {
      const settings = resolveConfig({ version: 1, messages: { commitMode } });
      const rules = new RuleRegistry([branchNameRule, pullRequestSourceRule, pullRequestTitleRule]);
      const results = executeRules(rules, { event: pr('missing type'), config: settings });
      expect(results.map((result) => result.status)).toEqual(['passed', 'passed', 'failed']);
      expect(renderReports(results).summary).toMatchObject({
        canProceed: false,
        policyFailures: 1,
        engineFailures: 0,
      });
    },
  );

  it('respects the preset and explicit overrides', () => {
    const minimal = resolveConfig({ version: 1, preset: 'Minimal' });
    const enabled = resolveConfig({
      version: 1,
      preset: 'Minimal',
      checks: { pullRequestTitle: true },
    });
    const disabled = resolveConfig({
      version: 1,
      preset: 'Strict',
      checks: { pullRequestTitle: false },
    });
    for (const settings of [minimal, disabled]) {
      const results = check('invalid', settings);
      expect(results[0]).toMatchObject({ status: 'skipped', reason: 'pullRequestTitle.disabled' });
      expect(renderReports(results).summary.canProceed).toBe(false);
      expect(renderReports(results).consoleText).toContain('disabled');
      expect(renderReports(results, 'zh-CN').markdown).toContain('已关闭');
    }
    expect(check('invalid', enabled)[0]?.status).toBe('failed');
  });

  it('does not inspect titles outside pull requests', () => {
    const input = { event: { kind: 'branch', source, target }, config } as const;
    const skipped = { status: 'skipped', reason: 'executor.eventNotApplicable' };
    expect(pullRequestTitleRule.evaluate(input)).toEqual(skipped);
    expect(executeRules(registry, input)[0]).toMatchObject(skipped);
  });

  it.each([
    ['fix: private-value\n::error::test', 'single line', '单行'],
    ['unknown: private-value', 'messages.types', 'messages.types'],
    ['fix: private-value' + 'x'.repeat(100), 'messages.titleMaxLength', 'messages.titleMaxLength'],
  ] as const)('renders a safe bilingual failure for case %#', (title, en, zh) => {
    const results = check(title);
    for (const [locale, hint] of [
      ['en', en],
      ['zh-CN', zh],
    ] as const) {
      const report = renderReports(results, locale);
      expect(report.summary.canProceed).toBe(false);
      for (const text of [report.consoleText, report.markdown]) {
        expect(text).toContain(hint);
        expect(text).not.toMatch(/private-value|::error::/);
      }
    }
  });

  it('keeps unknown title reasons private', () => {
    const report = renderReports([
      { id: 'JANUS-PR-001', status: 'failed', reason: 'private-reason' },
    ]);
    expect(report.consoleText).toContain('policy violation');
    expect(report.markdown).not.toContain('private-reason');
  });
});
