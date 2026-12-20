import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

type Gate = { shell: string; env: Record<string, string>; run: string };
type Workflow = {
  on: object;
  permissions: object;
  jobs: {
    review?: { uses: string };
    governance: { name: string; steps: Gate[] };
  };
};

function load(path: string): Workflow {
  return parse(readFileSync(path, 'utf8')) as Workflow;
}

const minimal = load('examples/pull-request/minimal.yml');
const full = load('examples/pull-request/full.yml');
const ci = load('.github/workflows/ci.yml');
const pr = parse(readFileSync('.github/workflows/janus-pr.yml', 'utf8')) as {
  jobs: { validate: { steps: { id: string; uses?: string }[] } };
};

// Compare with the references independently checked against Git by check:actions.
it('keeps the two caller examples read-only and scoped to PRs', () => {
  for (const workflow of [minimal, full]) {
    expect(workflow.on).toEqual({
      pull_request: {
        branches: ['master', 'develop'],
        types: ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review'],
      },
    });
    expect(workflow.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
    expect(workflow.jobs.governance.name).toBe('janus-governance');
  }
  expect(Object.keys(minimal.jobs)).toEqual(['governance']);
  const steps = pr.jobs.validate.steps.filter(({ id }) => ['branch', 'source'].includes(id));
  expect(steps).toHaveLength(2);
  expect(minimal.jobs.governance.steps.slice(0, -1)).toEqual(
    steps.map(({ id, uses }) => ({ id, uses })),
  );
  expect(Object.keys(full.jobs)).toEqual(['review', 'governance']);
  expect(full.jobs.review).toEqual({ uses: ci.jobs.review?.uses });
  expect(full.jobs.governance).toMatchObject({ needs: 'review', if: 'always()', permissions: {} });
  expect(full.jobs.governance.steps).toHaveLength(1);
});

function run(workflow: Workflow, env: Record<string, string>) {
  const gate = workflow.jobs.governance.steps.at(-1);
  if (!gate) throw new Error('Missing example gate');
  expect(gate.shell).toBe('node {0}');
  let code = 0;
  new Script(gate.run).runInNewContext(
    {
      process: {
        env,
        exit(status: number) {
          code = status;
        },
      },
      console: { error() {} },
    },
    { timeout: 1000 },
  );
  return code;
}

it('requires both Minimal actions to authorize the PR', () => {
  expect(minimal.jobs.governance.steps.at(-1)?.env).toEqual({
    BRANCH: '${{ steps.branch.outputs.can_proceed }}',
    SOURCE: '${{ steps.source.outputs.can_proceed }}',
  });
  expect(run(minimal, { BRANCH: 'true', SOURCE: 'true' })).toBe(0);
  for (const value of ['', 'false', 'TRUE']) {
    expect(run(minimal, { BRANCH: value, SOURCE: 'true' })).toBe(1);
    expect(run(minimal, { BRANCH: 'true', SOURCE: value })).toBe(1);
  }
});

it('blocks missing approval and unsuccessful Standard or Strict reviews', () => {
  expect(full.jobs.governance.steps[0]?.env).toEqual({
    RESULT: '${{ needs.review.result }}',
    APPROVED: '${{ needs.review.outputs.can_proceed }}',
  });
  expect(run(full, { RESULT: 'success', APPROVED: 'true' })).toBe(0);
  for (const RESULT of ['failure', 'skipped', 'cancelled', ''])
    expect(run(full, { RESULT, APPROVED: 'true' })).toBe(1);
  for (const APPROVED of ['', 'false', 'TRUE'])
    expect(run(full, { RESULT: 'success', APPROVED })).toBe(1);
});
