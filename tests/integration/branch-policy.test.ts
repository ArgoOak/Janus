import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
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

function policy(base: string, head: string, headId = '101', baseId = '101') {
  return run(jobs.policy.steps[0], { BASE: base, HEAD: head, HEAD_ID: headId, BASE_ID: baseId });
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
