import { resolveConfig } from '@janus/config';
import { executeRules, JANUS_ERRORS, RuleRegistry, type PullRequestEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { branchNameRule, pullRequestSourceRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const defaults = resolveConfig(undefined);
const sourceOnly = new RuleRegistry([pullRequestSourceRule]);
const both = new RuleRegistry([branchNameRule, pullRequestSourceRule]);
const upstream = { id: '101', fullName: 'example/project' };
const fork = { id: '202', fullName: 'contributor/project' };

function pr(head: string, base: string, repository = upstream): PullRequestEvent {
  return {
    kind: 'pull_request',
    number: 1,
    title: 'Synthetic change',
    source: { repository, name: head, sha: 'b'.repeat(40) },
    target: { repository: upstream, name: base, sha: 'a'.repeat(40) },
  };
}

function check(event: PullRequestEvent, config = defaults) {
  return executeRules(sourceOnly, { event, config });
}

describe('A02 pull request source and target', () => {
  const tasks = ['feature', 'fix', 'refactor', 'docs', 'test', 'perf', 'build', 'ci', 'chore'];
  it.each([
    ...tasks.map((type) => ({
      head: type + '/task-1',
      production: false,
      integration: true,
      external: true,
    })),
    { head: 'release/1.2.3', production: true, integration: true, external: false },
    { head: 'hotfix/1.0.0', production: true, integration: true, external: false },
    { head: 'master', production: false, integration: true, external: false },
    { head: 'develop', production: false, integration: false, external: false },
    { head: 'spike/trial', production: false, integration: false, external: false },
    { head: 'other/task', production: false, integration: false, external: false },
  ])('checks both targets and origins for $head', ({ head, production, integration, external }) => {
    for (const [repo, target, allowed] of [
      [upstream, 'master', production],
      [upstream, 'develop', integration],
      [fork, 'master', false],
      [fork, 'develop', external],
    ] as const) {
      const results = check(pr(head, target, repo));
      const report = renderReports(results);
      expect(results).toMatchObject([
        { id: 'JANUS-BRANCH-002', status: allowed ? 'passed' : 'failed' },
      ]);
      expect(report.summary, repo.fullName + ' -> ' + target).toMatchObject({
        canProceed: allowed,
        engineFailures: 0,
        policyFailures: allowed ? 0 : 1,
      });
    }
  });

  it('uses configured targets and task types instead of defaults', () => {
    const config = resolveConfig({
      version: 1,
      branches: {
        production: 'stable/main',
        integration: 'Next',
        taskTypes: ['ui-fix'],
      },
    });
    for (const event of [
      pr('ui-fix/navbar', 'Next', fork),
      pr('stable/main', 'Next'),
      pr('release/1.0.0', 'stable/main'),
      pr('hotfix/1.0.1', 'Next'),
    ])
      expect(check(event, config)[0]?.status).toBe('passed');
    for (const event of [
      pr('fix/navbar', 'Next'),
      pr('master', 'Next'),
      pr('stable/main', 'Next', fork),
      pr('ui-fix/navbar', 'develop'),
      pr('Next', 'stable/main'),
      pr('release/1.0.0', 'master'),
      pr('release/1.0.0', 'next'),
      pr('hotfix/1.0.1', 'stable/main', fork),
    ])
      expect(check(event, config)[0]?.status).toBe('failed');
  });

  it.each(['release/1.0.0-rc.1', 'hotfix/01.0.0', 'feature/team/a', 'fix/Bad', 'spike/x'])(
    'still rejects %s when A01 is disabled',
    (head) => {
      const config = resolveConfig({ version: 1, checks: { branchName: false } });
      const results = executeRules(both, { config, event: pr(head, 'develop') });
      expect(results).toMatchObject([
        { status: 'skipped' },
        { status: 'failed', reason: 'pullRequestSource.integration' },
      ]);
      expect(renderReports(results).summary.canProceed).toBe(false);
    },
  );

  it('leaves the length limit to A01', () => {
    const event = pr('fix/' + 'x'.repeat(97), 'develop');
    const results = executeRules(both, { event, config: defaults });
    expect(results).toMatchObject([{ reason: 'branchName.tooLong' }, { status: 'passed' }]);
    expect(renderReports(results).summary.canProceed).toBe(false);
  });

  it('skips a disabled A02 without disabling A01', () => {
    const config = resolveConfig({ version: 1, checks: { pullRequestSource: false } });
    const event = pr('fix/task', 'master');
    const results = executeRules(both, { event, config });
    expect(results).toMatchObject([
      { status: 'passed' },
      { status: 'skipped', reason: 'pullRequestSource.disabled' },
    ]);
    expect(renderReports(results).consoleText).toContain('disabled');
    expect(renderReports(check(event, config), 'zh-CN').markdown).toContain('已关闭');
    expect(renderReports(check(event, config)).summary.canProceed).toBe(false);
  });

  it('only applies to pull requests', () => {
    const { source, target } = pr('fix/task', 'develop');
    const input = { event: { kind: 'branch', source, target }, config: defaults } as const;
    const skipped = { status: 'skipped', reason: 'executor.eventNotApplicable' };
    expect(pullRequestSourceRule.evaluate(input)).toEqual(skipped);
    expect(executeRules(sourceOnly, input)[0]).toMatchObject(skipped);
  });

  it.each([
    [pr('fix/x', 'private-target'), 'target', 'configured', '配置中'],
    [pr('develop', 'master'), 'production', 'same repository', '同仓库'],
    [pr('spike/private-trial', 'develop'), 'integration', 'task branch', '普通任务'],
    [pr('release/1.2.3', 'master', fork), 'fork', 'fork', 'Fork'],
    [
      pr('fix/x', 'develop', { ...upstream, id: 'private-id' }),
      'identity',
      'repository IDs',
      '仓库 ID',
    ],
  ] as const)('renders a fixed diagnostic for case %#', (event, reason, en, zh) => {
    const results = check(event);
    expect(results).toEqual([
      { id: 'JANUS-BRANCH-002', status: 'failed', reason: 'pullRequestSource.' + reason },
    ]);
    for (const [locale, hint] of [
      ['en', en],
      ['zh-CN', zh],
    ] as const) {
      const report = renderReports(results, locale);
      for (const text of [report.consoleText, report.markdown]) {
        expect(text).toContain(hint);
        expect(text).not.toMatch(/private-|example\/project|contributor\/project/);
      }
    }
  });

  it('keeps unknown reasons private', () => {
    const report = renderReports([
      { id: 'JANUS-BRANCH-002', status: 'failed', reason: 'private-reason' },
    ]);
    expect(report.consoleText).toContain('policy violation');
    expect(report.markdown).not.toContain('private-reason');
  });

  it('rejects an untyped non-string source without coercion', () => {
    expect(check(pr(['master'] as unknown as string, 'develop'))[0]).toMatchObject({
      status: 'failed',
    });
  });

  it('preserves unexpected failures as executor errors', () => {
    const event = pr('fix/bug', 'develop', {
      ...upstream,
      get id(): string {
        throw new Error('private-exception');
      },
    });
    const results = check(event);
    expect(results[0]).toMatchObject({ status: 'failed', error: JANUS_ERRORS.exception });
    expect(renderReports(results).consoleText).not.toContain('private-exception');
  });
});
