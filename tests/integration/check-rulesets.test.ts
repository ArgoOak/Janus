import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { parse } from 'yaml';
import { checkRulesets } from '../../scripts/check-rulesets.js';

const root = mkdtempSync(join(tmpdir(), 'janus-check-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, '.github'));
mkdirSync(join(root, 'configs'));
for (const path of ['.github/janus.yml', 'configs/ruleset-bindings.yml', 'rulesets'])
  cpSync(path, join(root, path), { recursive: true });

it('verifies all tracked templates against the trusted inputs', async () => {
  expect(await checkRulesets(root)).toBe(18);
});

const merge = 'personal/restrict-merge';
const protect = 'organization/protect-master';
it.each([
  [merge, 'pull_request', 'exempt', 'bypass'],
  [merge, 'pull_request', 'always', 'bypass'],
  [merge, '"User"', '"OrganizationAdmin"', 'bypass'],
  [merge, '"actor_id": ', '"actor_id": 3', 'bypass'],
  [merge, '"bypass_mode"', '"ignored"', 'bypass'],
  [merge, '"branch"', '"tag"', 'ref target'],
  [merge, '"disabled"', '"active"', 'enforcement'],
  [merge, '"restrict-merge"', '"other"', 'name'],
  [merge, '{', '{"id":111,', 'fields'],
  [merge, '{', 'x', 'invalid JSON'],
  [merge, '{', ' {', 'noncanonical'],
  [merge, '{', '{"target":"tag",', 'noncanonical'],
  [protect, '"bypass_actors": []', '"bypass_actors": [{}]', 'bypass'],
  [protect, '"integration_id": ', '"integration_id": 1', 'required check'],
  [protect, 'janus-governance', 'other', 'required check'],
  [protect, '"merge"', '"squash"', 'rule'],
  [protect, 'refs/heads/master', 'refs/heads/develop', 'ref target'],
  [
    'organization/restrict-branch-names',
    'refs/heads/feature/*',
    'refs/heads/feature/**/*',
    'ref target',
  ],
  ['personal/restrict-tag-creation', 'refs/tags/v*', 'refs/tags/*', 'ref target'],
  ['personal/protect-tag-history', 'deletion', 'creation', 'rule'],
])('rejects %s change from %s to %s without rewriting it', async (name, before, after, reason) => {
  const path = join(root, 'rulesets', name + '.json');
  const original = readFileSync(path, 'utf8');
  const changed = original.replace(before, after);
  expect(changed).not.toEqual(original);
  try {
    writeFileSync(path, changed);
    await expect(checkRulesets(root)).rejects.toThrow(reason);
    expect(readFileSync(path, 'utf8')).toBe(changed);
  } finally {
    writeFileSync(path, original);
  }
});

it('rejects missing or extra JSON files independently', async () => {
  const path = join(root, 'rulesets/personal/restrict-merge.json');
  const copy = readFileSync(path);
  const extra = join(root, 'rulesets/organization/extra.JSON');
  try {
    rmSync(path);
    await expect(checkRulesets(root)).rejects.toThrow('Missing ruleset');
    writeFileSync(path, copy);
    writeFileSync(extra, copy);
    await expect(checkRulesets(root)).rejects.toThrow('Unexpected JSON');
  } finally {
    writeFileSync(path, copy);
    rmSync(extra, { force: true });
  }
});

it('checks before building locally and in the existing CI build job', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
    scripts: Record<string, string>;
  };
  const check = pkg.scripts.check?.split(' && ') ?? [];
  expect(check).toContain('npm run check:rulesets');
  expect(check.indexOf('npm run check:rulesets')).toBeLessThan(check.indexOf('npm run build'));
  expect(pkg.scripts['check:rulesets']).toBe(
    'npm run build:ruleset-deps && node scripts/check-rulesets.ts',
  );
  const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
    jobs: { checks: { steps: { run?: string; if?: string }[] } };
  };
  const steps = workflow.jobs.checks.steps;
  const index = steps.findIndex((step) => step.run === 'npm run check:rulesets');
  expect(index).toBeGreaterThan(-1);
  expect(steps[index]?.if).toBe("matrix.task == 'build'");
  expect(index).toBeLessThan(steps.findIndex((step) => step.run?.includes('matrix.task')));
  expect(steps.some((step) => step.run?.includes('generate:rulesets'))).toBe(false);
});

it('matches Janus branch triggers and required job names to the generated templates', () => {
  const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
    on: { pull_request: { branches: string[] } };
    jobs: { policy: { name: string }; governance: { name: string }; quality: { name: string } };
  };
  const branches = ci.on.pull_request.branches;
  expect(branches).toHaveLength(2);
  expect(ci.jobs.policy.name).toBe("janus-branch-policy-${{ github.base_ref || 'non-pr' }}");
  expect(ci.jobs.governance.name).toBe(
    "${{ github.event_name == 'pull_request' && 'janus-governance' || 'janus-non-pr' }}",
  );
  for (const name of ['protect-master', 'protect-develop']) {
    const template = JSON.parse(
      readFileSync(join(root, 'rulesets/organization', name + '.json'), 'utf8'),
    ) as {
      conditions: { ref_name: { include: string[] } };
      rules: { type: string; parameters?: { required_status_checks: { context: string }[] } }[];
    };
    const [ref] = template.conditions.ref_name.include;
    const branch = ref?.slice('refs/heads/'.length);
    expect(branches).toContain(branch);
    const checks = template.rules.find((rule) => rule.type === 'required_status_checks')?.parameters
      ?.required_status_checks;
    expect(checks?.map((check) => check.context)).toEqual([
      'janus-branch-policy-' + branch,
      'janus-governance',
      ci.jobs.quality.name,
    ]);
  }
});
