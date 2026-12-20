import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry, type PullRequestEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { branchNameRule, pullRequestSourceRule } from '@janus/rules';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

type Step = { shell: string; run: string; env: Record<string, string> };
const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: {
    policy: { steps: [Step]; if: string; permissions: object; name: string };
    checks: { needs: string; if: string };
    quality: { steps: [Step]; if: string; needs: string[]; name: string };
  };
};

// Exercise the inline scripts with synthetic metadata, without GitHub credentials.
function run(step: Step, env: Record<string, string>) {
  expect(step.shell).toBe('node {0}');
  const exit = new Error('Script exited');
  let status = 0;
  let stderr = '';
  const context = {
    process: {
      env,
      exit(code: number) {
        status = code;
        throw exit;
      },
    },
    console: {
      log() {},
      error(message: string) {
        stderr += message;
      },
    },
  };
  try {
    new Script(step.run).runInNewContext(context, { timeout: 1000 });
  } catch (error) {
    if (error !== exit) throw error;
  }
  return { status, stderr };
}

const registry = new RuleRegistry([branchNameRule, pullRequestSourceRule]);
const config = resolveConfig(undefined);

// Compare the default library policy with the actual CI script for every fixture.
// Identical names and commits must never substitute for a repository ID.
function policy(
  base: string,
  head: string,
  headId = '101',
  baseId = '101',
  sourceName = 'example/project',
) {
  const ci = run(jobs.policy.steps[0], {
    BASE: base,
    HEAD: head,
    HEAD_ID: headId,
    BASE_ID: baseId,
  });
  const sha = 'a'.repeat(40);
  const event: PullRequestEvent = {
    kind: 'pull_request',
    number: 1,
    title: 'Synthetic change',
    target: { repository: { id: baseId, fullName: 'example/project' }, name: base, sha },
    source: { repository: { id: headId, fullName: sourceName }, name: head, sha },
  };
  const results = executeRules(registry, { event, config });
  const { summary } = renderReports(results);
  expect(summary, JSON.stringify({ base, head, headId, baseId })).toMatchObject({
    total: 2,
    engineFailures: 0,
    counts: { skipped: 0 },
    canProceed: ci.status === 0,
  });
  return { ...ci, results };
}

it('gates the matrix on PR policy and always aggregates both results', () => {
  expect(jobs.policy.permissions).toEqual({});
  expect(jobs.policy.if).toBe("github.event_name == 'pull_request'");
  expect(jobs.policy.name).toContain('github.base_ref');
  expect(jobs.policy.steps).toHaveLength(1);
  expect(jobs.policy.steps[0].env).toEqual({
    BASE: '${{ github.base_ref }}',
    HEAD: '${{ github.head_ref }}',
    BASE_ID: '${{ github.event.pull_request.base.repo.id }}',
    HEAD_ID: '${{ github.event.pull_request.head.repo.id }}',
  });
  expect(jobs.checks.needs).toBe('policy');
  expect(jobs.checks.if).toBe(
    "${{ !cancelled() && (github.event_name != 'pull_request' || needs.policy.result == 'success') }}",
  );
  expect(jobs.quality.name).toBe('janus-quality');
  expect(jobs.quality.if).toBe('always()');
  expect(jobs.quality.needs).toEqual(['policy', 'checks']);
  expect(jobs.quality.steps[0].env).toEqual({
    EVENT: '${{ github.event_name }}',
    POLICY: '${{ needs.policy.result }}',
    RESULT: '${{ needs.checks.result }}',
  });
});

it.each(['feature', 'fix', 'refactor', 'docs', 'test', 'perf', 'build', 'ci', 'chore'])(
  'accepts %s tasks from upstream or forks only into develop',
  (type) => {
    const head = type + '/task-42';
    expect(policy('develop', head).status).toBe(0);
    expect(policy('develop', head, '202').status).toBe(0);
    expect(policy('master', head).status).toBe(1);
    expect(policy('master', head, '202').status).toBe(1);
  },
);

it.each(['master', 'develop'])('checks upstream release identity and version for %s', (base) => {
  for (const head of ['release/0.10.2', 'hotfix/1.2.3']) {
    expect(policy(base, head).status).toBe(0);
    expect(policy(base, head, '202').status).toBe(1);
  }
  for (const head of [
    'release/01.2.3',
    'release/1.02.3',
    'hotfix/1.2.03',
    'hotfix/1.2',
    'release/v1.2.3',
    'release/1.0.0-rc.1',
    'release/1.2.3/nested',
    'spike/demo',
  ]) {
    expect(policy(base, head).status).toBe(1);
  }
});

it('blocks PR #3 and allows only upstream master to sync back', () => {
  const blocked = policy('master', 'develop');
  expect(blocked.status).toBe(1);
  expect(blocked.stderr).toContain('A02 master');
  expect(policy('develop', 'master').status).toBe(0);
  expect(policy('develop', 'master', '202').status).toBe(1);
  expect(policy('master', 'master').status).toBe(1);
});

it.each(['master', 'develop'])(
  'rejects prohibited sources into %s from either repository',
  (base) => {
    for (const head of ['develop', 'spike/prototype', 'other/task']) {
      for (const id of ['101', '202']) {
        expect(policy(base, head, id).status).toBe(1);
      }
    }
    expect(policy(base, 'master', '202').status).toBe(1);
  },
);

it.each([
  ['master', 'release/0.10.2'],
  ['master', 'hotfix/1.2.3'],
  ['develop', 'release/0.10.2'],
  ['develop', 'hotfix/1.2.3'],
  ['develop', 'master'],
])('uses exact repository IDs for %s from %s even beyond safe integers', (base, head) => {
  const target = '9007199254740992';
  const fork = '9007199254740993';
  const denied = policy(base, head, fork, target);
  expect(denied.status).toBe(1);
  expect(denied.results).toMatchObject([
    { id: 'JANUS-BRANCH-001', status: 'passed' },
    { id: 'JANUS-BRANCH-002', status: 'failed', reason: 'pullRequestSource.fork' },
  ]);
  // A rename may change the display name while preserving identity.
  expect(policy(base, head, target, target, 'example/previous-name').status).toBe(0);
});

it.each(['', '0', '0101', '-1', '1.5', '1e2', '101 ', '１０１'])(
  'blocks malformed repository ID %j on either side before granting task or release access',
  (invalid) => {
    for (const [base, head, headId, baseId] of [
      ['develop', 'fix/task', invalid, '101'],
      ['develop', 'fix/task', '101', invalid],
      ['master', 'release/1.2.3', invalid, invalid],
    ] as const) {
      const denied = policy(base, head, headId, baseId);
      expect(denied.status).toBe(1);
      expect(denied.stderr).toContain('A02');
      expect(denied.results[1]).toMatchObject({
        status: 'failed',
        reason: 'pullRequestSource.identity',
      });
    }
  },
);

it('rejects malformed names and missing identities', () => {
  expect(policy('develop', 'fix/' + 'a'.repeat(96)).status).toBe(0);
  for (const head of [
    '',
    'fix/' + 'a'.repeat(97),
    'fix/owner/task',
    'fix/Task',
    'fix/-a',
    'fix/a-',
    'fix/a--b',
    'fix/a_b',
    'unknown/a',
    'fix/$(id)',
  ]) {
    expect(policy('develop', head).status).toBe(1);
  }
  expect(policy('develop', 'fix/task', '').status).toBe(1);
  expect(policy('master', 'release/1.2.3', '', '').status).toBe(1);
  expect(policy('unknown', 'fix/task').status).toBe(1);
});

it.each([
  ['pull_request', 'success', 'success', 0],
  ['pull_request', 'failure', 'skipped', 1],
  ['pull_request', 'skipped', 'success', 1],
  ['pull_request', 'cancelled', 'skipped', 1],
  ['pull_request', 'success', 'failure', 1],
  ['pull_request', 'success', 'cancelled', 1],
  ['push', 'skipped', 'success', 0],
  ['workflow_dispatch', 'skipped', 'success', 0],
  ['workflow_dispatch', 'skipped', 'skipped', 1],
] as const)('aggregates %s / %s / %s', (EVENT, POLICY, RESULT, expected) => {
  expect(run(jobs.quality.steps[0], { EVENT, POLICY, RESULT }).status).toBe(expected);
});
