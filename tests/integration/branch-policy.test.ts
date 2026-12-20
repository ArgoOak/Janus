import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { parseConfigYaml, resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry, type PullRequestEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { branchNameRule, pullRequestSourceRule } from '@janus/rules';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

type Step = { shell: string; run: string; env: Record<string, string> };
const workflowPin = '852643bc81fd800ba6854e9b0a4cf3f41bb5d2ea';
type Summary = { steps: [Step]; if: string; needs: string[]; name: string; permissions?: object };
const version = parse(readFileSync('.github/workflows/version-governance.yml', 'utf8')) as {
  on: object;
  permissions: object;
  jobs: { tag: object; release: object; report: Summary };
};

const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: {
    policy: { steps: [Step]; if: string; permissions: object; name: string };
    checks: { needs: string; if: string };
    review: object;
    governance: Summary;
    quality: Summary;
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
  expect(jobs.review).toEqual({
    needs: 'policy',
    if: "github.event_name == 'pull_request' && needs.policy.result == 'success'",
    permissions: { contents: 'read', 'pull-requests': 'read' },
    uses: 'ArgoOak/Janus/.github/workflows/janus-pr.yml@' + workflowPin,
  });
  expect(jobs.governance.name).toBe(
    "${{ github.event_name == 'pull_request' && 'janus-governance' || 'janus-non-pr' }}",
  );
  expect(jobs.governance.permissions).toEqual({});
  expect(jobs.governance.needs).toEqual(['policy', 'review']);
  expect(jobs.governance.if).toBe("always() && github.event_name == 'pull_request'");
  expect(jobs.governance.steps).toHaveLength(1);
  expect(jobs.governance.steps[0].env).toEqual({
    POLICY: '${{ needs.policy.result }}',
    REVIEW: '${{ needs.review.result }}',
    APPROVED: '${{ needs.review.outputs.can_proceed }}',
  });
  expect(jobs.checks.needs).toBe('governance');
  expect(jobs.checks.if).toBe(
    "${{ !cancelled() && (github.event_name != 'pull_request' || needs.governance.result == 'success') }}",
  );
  expect(jobs.quality.name).toBe('janus-quality');
  expect(jobs.quality.if).toBe('always()');
  expect(jobs.quality.needs).toEqual(['policy', 'governance', 'checks']);
  expect(jobs.quality.permissions).toEqual({});
  expect(jobs.quality.steps[0].env).toEqual({
    EVENT: '${{ github.event_name }}',
    POLICY: '${{ needs.policy.result }}',
    GOVERNANCE: '${{ needs.governance.result }}',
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
  const GOVERNANCE = EVENT === 'pull_request' ? 'success' : 'skipped';
  expect(run(jobs.quality.steps[0], { EVENT, POLICY, GOVERNANCE, RESULT }).status).toBe(expected);
});

// Feed the real source verdict into both CI summaries. Only external job results are simulated.
it.each([
  ['develop', 'feature/rulesets', '101', 'success', 'true', 'success', [0, 0, 0]],
  ['develop', 'fix/fork', '202', 'success', 'true', 'success', [0, 0, 0]],
  ['master', 'release/1.0.0', '101', 'success', 'true', 'success', [0, 0, 0]],
  ['develop', 'hotfix/1.0.1', '101', 'success', 'true', 'success', [0, 0, 0]],
  ['master', 'develop', '101', 'skipped', '', 'skipped', [1, 1, 1]],
  ['master', 'release/1.0.0', '202', 'skipped', '', 'skipped', [1, 1, 1]],
  ['develop', 'test/missing', '101', 'success', '', 'skipped', [0, 1, 1]],
  ['develop', 'test/denied', '101', 'success', 'false', 'skipped', [0, 1, 1]],
  ['master', 'hotfix/1.0.1', '101', 'cancelled', '', 'skipped', [0, 1, 1]],
  ['develop', 'test/matrix', '101', 'success', 'true', 'failure', [0, 0, 1]],
  ['master', 'release/1.2.3', '101', 'success', 'true', '', [0, 0, 1]],
] as const)(
  'checks all required outcomes for %s from %s (repo %s)',
  (base, head, id, REVIEW, APPROVED, RESULT, expected) => {
    const source = policy(base, head, id).status;
    const POLICY = source === 0 ? 'success' : 'failure';
    const governance = run(jobs.governance.steps[0], { POLICY, REVIEW, APPROVED }).status;
    const GOVERNANCE = governance === 0 ? 'success' : 'failure';
    const quality = run(jobs.quality.steps[0], {
      EVENT: 'pull_request',
      POLICY,
      GOVERNANCE,
      RESULT,
    }).status;
    expect([source, governance, quality]).toEqual(expected);
  },
);

it('uses the standard policy without local overrides', () => {
  const repo = parseConfigYaml(readFileSync('.github/janus.yml', 'utf8'));
  expect(repo).toEqual({ version: 1, preset: 'Standard' });
  expect(resolveConfig(repo)).toEqual(config);
});

it('requires a successful source and an explicit approval before starting the matrix', () => {
  const gate = jobs.governance.steps[0];
  const passed = { POLICY: 'success', REVIEW: 'success', APPROVED: 'true' };
  expect(run(gate, passed).status).toBe(0);
  for (const status of ['skipped', 'failure', 'cancelled', '']) {
    expect(run(gate, { ...passed, POLICY: status }).status).toBe(1);
    expect(run(gate, { ...passed, REVIEW: status }).status).toBe(1);
    expect(
      run(jobs.quality.steps[0], {
        EVENT: 'pull_request',
        POLICY: 'success',
        GOVERNANCE: status,
        RESULT: 'success',
      }).status,
    ).toBe(1);
  }
  for (const APPROVED of ['false', 'TRUE', '', '1']) {
    expect(run(gate, { ...passed, APPROVED }).status).toBe(1);
  }
});

it('calls only the tagged or published event workflow with trusted repository inputs', () => {
  expect(version.on).toEqual({ push: { tags: ['v*'] }, release: { types: ['published'] } });
  expect(version.permissions).toEqual({});
  expect(Object.keys(version.jobs)).toEqual(['tag', 'release', 'report']);
  const target = {
    target_branch: '${{ vars.JANUS_TARGET_BRANCH }}',
    target_sha: '${{ vars.JANUS_TARGET_SHA }}',
  };
  expect(version.jobs.tag).toEqual({
    if: "github.event_name == 'push'",
    permissions: { contents: 'read' },
    uses: 'ArgoOak/Janus/.github/workflows/janus-tag.yml@' + workflowPin,
    with: target,
  });
  expect(version.jobs.release).toEqual({
    if: "github.event_name == 'release'",
    permissions: { contents: 'read', checks: 'read' },
    uses: 'ArgoOak/Janus/.github/workflows/janus-release.yml@' + workflowPin,
    with: { ...target, required_checks: '${{ vars.JANUS_REQUIRED_CHECKS }}' },
  });
  const { report } = version.jobs;
  expect(report.name).toBe('janus-version-governance');
  expect(report.if).toBe('always()');
  expect(report.needs).toEqual(['tag', 'release']);
  expect(report.steps).toHaveLength(1);
  expect(report.steps[0].env).toEqual({
    EVENT: '${{ github.event_name }}',
    TAG: '${{ needs.tag.result }}',
    TAG_APPROVED: '${{ needs.tag.outputs.can_proceed }}',
    RELEASE: '${{ needs.release.result }}',
    RELEASE_APPROVED: '${{ needs.release.outputs.can_proceed }}',
  });
});

it.each(['push', 'release'])(
  'only accepts an affirmative result for the selected %s workflow',
  (EVENT) => {
    const job = EVENT === 'push' ? 'TAG' : 'RELEASE';
    const other = job === 'TAG' ? 'RELEASE' : 'TAG';
    const approved = job + '_APPROVED';
    const gate = version.jobs.report.steps[0];
    const passed = { EVENT, [job]: 'success', [other]: 'skipped', [approved]: 'true' };
    expect(run(gate, passed).status).toBe(0);
    expect(run(gate, { ...passed, EVENT: 'workflow_dispatch' }).status).toBe(1);
    for (const status of ['failure', 'skipped', 'cancelled', '']) {
      expect(run(gate, { ...passed, [job]: status }).status).toBe(1);
    }
    for (const status of ['success', 'failure', 'cancelled', '']) {
      expect(run(gate, { ...passed, [other]: status }).status).toBe(1);
    }
    for (const output of ['false', 'TRUE', '']) {
      expect(
        run(gate, { ...passed, [approved]: output, [other + '_APPROVED']: 'true' }).status,
      ).toBe(1);
    }
  },
);
