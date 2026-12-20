import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parse } from 'yaml';
import { expect, it } from 'vitest';
import { checkWorkflows } from '../../scripts/check-workflows.js';

const root = process.cwd();
const current = (path: string) => readFileSync(join(root, path));

it('compares all three workflows and both files for each Action', () => {
  const paths = new Set<string>();
  checkWorkflows(root, (commit, path) => {
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    paths.add(path);
    return current(path);
  });
  expect(paths.size).toBe(19);
});

it.each([
  '.github/workflows/janus-pr.yml',
  'actions/tag/action.yml',
  'actions/files/dist/index.cjs',
])('rejects a changed pinned file at %s', (changed) => {
  expect(() =>
    checkWorkflows(root, (_, path) => (path === changed ? Buffer.from('stale') : current(path))),
  ).toThrow('Pinned content differs for ' + changed);
});

it.each([
  ['actions/checkout@v6', 'Expected a full SHA'],
  ['ArgoOak/Janus/actions/tag@abcd123', 'Expected a full SHA'],
  ['ArgoOak/Janus/actions/../file@' + 'a'.repeat(40), 'Unexpected Janus reference'],
  ['actions/checkout@' + 'b'.repeat(40), 'Expected references to all three'],
])('fails closed on incomplete or unsafe workflow references %s', (uses, reason) => {
  const dir = mkdtempSync(join(tmpdir(), 'janus-pins-'));
  try {
    const workflows = join(dir, '.github', 'workflows');
    mkdirSync(workflows, { recursive: true });
    writeFileSync(
      join(workflows, 'test.yaml'),
      JSON.stringify({ jobs: { sample: { steps: [{ uses }] } } }),
    );
    expect(() =>
      checkWorkflows(dir, () => {
        throw new Error('Unexpected lookup');
      }),
    ).toThrow(reason);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('runs distribution checks before any build can replace the files', () => {
  const pkg = JSON.parse(current('package.json').toString()) as { scripts: Record<string, string> };
  const commands = pkg.scripts.check?.split(' && ') ?? [];
  expect(pkg.scripts['check:actions']).toBe(
    'node scripts/build-actions.mjs --check && node scripts/check-workflows.ts',
  );
  expect(commands).toContain('npm run check:actions');
  expect(commands.indexOf('npm run check:actions')).toBeLessThan(commands.indexOf('npm run build'));
  const ci = parse(current('.github/workflows/ci.yml').toString()) as {
    jobs: {
      checks: {
        steps: { uses?: string; with?: Record<string, unknown>; if?: string; run?: string }[];
      };
    };
  };
  const steps = ci.jobs.checks.steps;
  expect(steps.find((step) => step.uses?.startsWith('actions/checkout@'))?.with).toEqual({
    'persist-credentials': false,
    'fetch-depth': "${{ matrix.task == 'build' && '0' || '1' }}",
  });
  const lint = steps.findIndex((step) => step.run?.includes('sha256sum --check'));
  const check = steps.findIndex((step) => step.run === 'npm run check:actions');
  const build = steps.findIndex((step) => step.run === 'npm run "${{ matrix.task }}"');
  expect(lint).toBeGreaterThan(-1);
  expect(steps[lint]?.if).toBe("matrix.task == 'build'");
  expect(steps[lint]?.run).toMatch(/[a-f0-9]{64} {2}\$archive/);
  expect(check).toBeGreaterThan(lint);
  expect(steps[check]?.if).toBe("matrix.task == 'build'");
  expect(check).toBeLessThan(build);
});
