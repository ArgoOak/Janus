import { resolveConfig } from '@janus/config';
import {
  executeRules,
  JANUS_ERRORS,
  RuleRegistry,
  type JanusFacts,
  type PullRequestEvent,
} from '@janus/core';
import { renderReports } from '@janus/reporter';
import { commitMessageRule, pullRequestTitleRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const standard = resolveConfig(undefined);
const strict = resolveConfig({ version: 1, preset: 'Strict' });
const minimal = resolveConfig({ version: 1, preset: 'Minimal' });
const registry = new RuleRegistry([commitMessageRule]);
const target = {
  repository: { id: '101', fullName: 'example/demo' },
  name: 'develop',
  sha: 'a'.repeat(40),
};
const event: PullRequestEvent = {
  kind: 'pull_request',
  number: 1,
  title: 'fix: valid title',
  target,
  source: { ...target, name: 'fix/sample', sha: 'b'.repeat(40) },
};

function facts(...messages: string[]) {
  return {
    commits: messages.map((message, index) => ({
      sha: (index + 1).toString(16).padStart(40, '0'),
      message,
    })),
  };
}

function check(data: JanusFacts, config = standard) {
  return executeRules(registry, { event, config, facts: data });
}

describe('A04 commit messages', () => {
  it.each([standard, strict])(
    'accepts valid headers and multiline bodies in $messages.commitMode',
    (config) => {
      const data = facts(
        'feat(ui)!: 支持中文\n\nBody with a colon: and spaces\n\nBREAKING CHANGE: new format',
        'fix: handle CRLF\r\n\r\nDetails\r\nSigned-off-by: Example',
        'docs(文档): explain the change\n',
        'revert!: undo change',
      );
      expect(check(data, config)).toEqual([{ id: 'JANUS-COMMIT-001', status: 'passed' }]);
    },
  );

  it.each([
    { config: standard, mode: 'Relaxed', status: 'warning', allowed: true },
    { config: strict, mode: 'Strict', status: 'failed', allowed: false },
  ])(
    'checks every commit and reports one $status in $mode',
    ({ config, mode, status, allowed }) => {
      const data = facts(
        'fix: ok',
        'private-subject\n\n::error::private-body',
        'docs: ok',
        'unknown: private-token',
      );
      const results = check(data, config);
      expect(results).toEqual([
        {
          id: 'JANUS-COMMIT-001',
          status,
          reason: 'commitMessage.invalid',
          actual: '2',
          expected: '0',
        },
      ]);
      for (const locale of ['en', 'zh-CN'] as const) {
        const report = renderReports(results, locale);
        expect(report.summary).toMatchObject({
          total: 1,
          status,
          canProceed: allowed,
          engineFailures: 0,
          policyFailures: allowed ? 0 : 1,
        });
        for (const text of [report.consoleText, report.markdown]) {
          expect(text).toContain(mode);
          expect(text).toContain('messages.types');
          expect(text).not.toMatch(/private-|::error::|0000000000/);
        }
      }
    },
  );

  it.each([
    '',
    '  ',
    '\nfix: later',
    '\r\nfix: later',
    'fix: \u200b',
    'fix: bad\rtext',
    'fix: bad\u2028text',
    'feat(): missing scope',
    'fix:  extra space',
    'Fix: uppercase',
    'Merge pull request #42',
    'fixup! fix: test',
    'squash! feat: test',
  ])('does not exempt or rewrite %j', (message) => {
    const data = facts('fix: valid', message);
    expect(check(data)[0]).toMatchObject({ status: 'warning', actual: '1' });
    expect(check(data, strict)[0]).toMatchObject({ status: 'failed', actual: '1' });
  });

  it('uses configured types without imposing the PR title length limit on commits', () => {
    const config = resolveConfig({
      version: 1,
      messages: { types: ['ui-fix'], titleMaxLength: 9, commitMode: 'Strict' },
    });
    expect(check(facts('ui-fix(core)!: ' + 'x'.repeat(120)), config)[0]?.status).toBe('passed');
    expect(check(facts('fix: ok'), config)[0]?.status).toBe('failed');
  });

  it('honors explicit mode overrides in both directions', () => {
    const relaxed = resolveConfig({
      version: 1,
      preset: 'Strict',
      messages: { commitMode: 'Relaxed' },
    });
    const enabled = resolveConfig({
      version: 1,
      preset: 'Minimal',
      checks: { commitMessage: true },
      messages: { commitMode: 'Strict' },
    });
    expect(check(facts('invalid'), relaxed)[0]?.status).toBe('warning');
    expect(check(facts('invalid'), enabled)[0]?.status).toBe('failed');
  });

  it('does not let a warning override a blocking title decision', () => {
    const rules = new RuleRegistry([pullRequestTitleRule, commitMessageRule]);
    const results = executeRules(rules, {
      config: standard,
      event: { ...event, title: 'invalid' },
      facts: facts('invalid'),
    });
    expect(results.map((result) => result.status)).toEqual(['failed', 'warning']);
    expect(renderReports(results).summary).toMatchObject({
      canProceed: false,
      policyFailures: 1,
      counts: { warning: 1 },
    });
  });

  it('skips disabled checks before requesting commits', () => {
    const disabled = resolveConfig({
      version: 1,
      preset: 'Strict',
      checks: { commitMessage: false },
    });
    for (const config of [minimal, disabled]) {
      const results = executeRules(registry, { event, config });
      expect(results).toEqual([
        { id: 'JANUS-COMMIT-001', status: 'skipped', reason: 'executor.disabled' },
      ]);
      expect(renderReports(results).summary.canProceed).toBe(false);
      expect(renderReports(results).consoleText).toContain('disabled');
      expect(renderReports(results, 'zh-CN').markdown).toContain('已关闭');
      expect(check(facts('bad'), config)).toEqual(results);
    }
  });

  it('skips non-PR events without requesting commits', () => {
    const branch = { kind: 'branch', target, source: event.source } as const;
    expect(executeRules(registry, { event: branch, config: strict })[0]).toMatchObject({
      status: 'skipped',
      reason: 'executor.eventNotApplicable',
    });
  });

  it.each([standard, strict])(
    'distinguishes missing, malformed and empty lists in $messages.commitMode',
    (config) => {
      for (const data of [{}, { commits: 'bad' } as unknown as JanusFacts]) {
        const results = check(data, config);
        expect(results[0]).toMatchObject({
          status: 'failed',
          error: JANUS_ERRORS.missingFacts,
          missingFacts: ['commits'],
        });
        expect(renderReports(results).summary).toMatchObject({
          engineFailures: 1,
          canProceed: false,
        });
      }
      expect(check(facts(), config)[0]?.status).toBe('passed');
    },
  );

  it.each([null, {}, { message: 123 }, { message: null }])(
    'blocks unreadable entries even after a warning in case %#',
    (entry) => {
      const data = { commits: [...facts('bad').commits, entry] } as unknown as JanusFacts;
      const results = check(data);
      expect(results[0]).toMatchObject({ status: 'failed', reason: 'commitMessage.invalidData' });
      expect(renderReports(results).consoleText).toContain('message string');
      expect(renderReports(results, 'zh-CN').markdown).toContain('字符串');
    },
  );

  it('fails closed if the evaluator is called without the required list', () => {
    expect(commitMessageRule.evaluate({ event, config: standard })).toEqual({
      status: 'failed',
      reason: 'commitMessage.invalidData',
    });
  });

  it('keeps unknown reasons private', () => {
    const report = renderReports([
      { id: 'JANUS-COMMIT-001', status: 'warning', reason: 'private-reason' },
    ]);
    expect(report.consoleText).not.toContain('private-reason');
  });
});
