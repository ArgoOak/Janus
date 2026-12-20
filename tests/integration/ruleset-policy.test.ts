import { readFileSync } from 'node:fs';
import { parseConfigYaml } from '@janus/config';
import { expect, it } from 'vitest';
import { defineRulesets, type RulesetBindings } from '../../scripts/ruleset-policy.js';

const file = parseConfigYaml(readFileSync('.github/janus.yml', 'utf8'));
const personal: RulesetBindings = {
  scope: 'personal',
  owner: 'Example',
  owners: [{ login: 'example', id: 101 }],
  roles: { merge: 'Example', release: 'EXAMPLE', tag: 'example' },
  actionsAppId: 900,
};
const organization: RulesetBindings = {
  ...personal,
  scope: 'organization',
  owner: 'Example-Org',
  owners: [...personal.owners, { login: 'maintainer', id: 202 }, { login: 'publisher', id: 303 }],
  roles: { merge: 'example', release: 'maintainer', tag: 'publisher' },
};
const policies = defineRulesets(file, organization);
function get(name: string) {
  const policy = policies.find((entry) => entry.name === name);
  if (!policy) throw new Error('Missing ' + name);
  return policy;
}

it('defines six branch and three tag policies with no ambient authority', () => {
  expect(policies.filter((p) => p.target === 'branch')).toHaveLength(6);
  expect(policies.filter((p) => p.target === 'tag')).toHaveLength(3);
  expect(new Set(policies.map((p) => p.name)).size).toBe(9);
  expect(policies.filter((p) => p.bypass_actors.length).map((p) => p.name)).toEqual([
    'restrict-release-management',
    'restrict-merge',
    'restrict-tag-creation',
  ]);
  expect(defineRulesets(undefined, organization)).toEqual(policies);
  expect(defineRulesets({ version: 1, preset: 'Strict' }, organization)).toEqual(policies);
});

it('binds a personal repository only to its individual owner for all three roles', () => {
  const result = defineRulesets(file, personal);
  expect(result.flatMap((p) => p.bypass_actors)).toEqual(
    ['always', 'pull_request', 'always'].map((bypass_mode) => ({
      actor_type: 'User',
      actor_id: 101,
      bypass_mode,
    })),
  );
  expect(result.map(({ name, conditions, rules }) => ({ name, conditions, rules }))).toEqual(
    policies.map(({ name, conditions, rules }) => ({ name, conditions, rules })),
  );
});

it.each([
  ['restrict-merge', 101, 'pull_request'],
  ['restrict-release-management', 202, 'always'],
  ['restrict-tag-creation', 303, 'always'],
] as const)('assigns %s to its own named owner only', (name, actor_id, bypass_mode) => {
  expect(get(name).bypass_actors).toEqual([{ actor_type: 'User', actor_id, bypass_mode }]);
});

it('keeps creation, update and history rules independent', () => {
  const short = [
    'feature',
    'fix',
    'refactor',
    'docs',
    'test',
    'perf',
    'build',
    'ci',
    'chore',
    'spike',
    'release',
    'hotfix',
  ];
  const managed = ['refs/heads/release/*', 'refs/heads/hotfix/*'];
  expect(get('restrict-branch-names').conditions.ref_name).toEqual({
    include: ['~ALL'],
    exclude: short.map((type) => 'refs/heads/' + type + '/*'),
  });
  expect(get('restrict-tag-names').conditions.ref_name).toEqual({
    include: ['~ALL'],
    exclude: ['refs/tags/v*'],
  });
  for (const name of ['restrict-tag-creation', 'protect-tag-history'])
    expect(get(name).conditions.ref_name).toEqual({ include: ['refs/tags/v*'], exclude: [] });
  for (const name of ['restrict-release-management', 'protect-release-history'])
    expect(get(name).conditions.ref_name).toEqual({ include: managed, exclude: [] });
  expect(get('restrict-merge').conditions.ref_name).toEqual({
    include: ['refs/heads/master', 'refs/heads/develop'],
    exclude: [],
  });
  const update = { type: 'update', parameters: { update_allows_fetch_and_merge: false } };
  expect(get('restrict-merge').rules).toEqual([update]);
  expect(get('restrict-release-management').rules).toEqual([
    { type: 'creation' },
    update,
    { type: 'deletion' },
  ]);
  expect(get('protect-release-history').rules).toEqual([{ type: 'non_fast_forward' }]);
  expect(get('protect-tag-history').rules).toEqual([update, { type: 'deletion' }]);
  for (const name of ['restrict-tag-names', 'restrict-tag-creation', 'restrict-branch-names'])
    expect(get(name).rules).toEqual([{ type: 'creation' }]);
});

it.each(['master', 'develop'])('requires the right PR and Actions checks on %s', (branch) => {
  const production = branch === 'master';
  const item = get('protect-' + branch);
  expect(item.conditions.ref_name).toEqual({ include: ['refs/heads/' + branch], exclude: [] });
  expect(item.rules).toEqual([
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    {
      type: 'pull_request',
      parameters: {
        allowed_merge_methods: production ? ['merge'] : ['merge', 'squash'],
        required_approving_review_count: 0,
        required_review_thread_resolution: true,
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: false,
        require_last_push_approval: false,
      },
    },
    {
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: production,
        do_not_enforce_on_create: false,
        required_status_checks: [
          'janus-branch-policy-' + branch,
          'janus-governance',
          'janus-quality',
        ].map((context) => ({ context, integration_id: 900 })),
      },
    },
  ]);
});

it('derives all ref patterns and check names from resolved configuration', () => {
  const result = defineRulesets(
    {
      version: 1,
      branches: { production: 'stable', integration: 'next', taskTypes: ['work'] },
      tags: { prefix: 'rel-' },
    },
    personal,
  );
  const encoded = JSON.stringify(result);
  for (const previous of [
    'refs/heads/master',
    'refs/heads/develop',
    'refs/heads/feature/',
    'refs/tags/v',
    'janus-branch-policy-develop',
  ])
    expect(encoded).not.toContain(previous);
  for (const expected of [
    'refs/heads/stable',
    'refs/heads/next',
    'refs/heads/work/*',
    'refs/tags/rel-*',
    'janus-branch-policy-next',
    'janus-branch-policy-stable',
  ])
    expect(encoded).toContain(expected);
});

it('rejects incompatible workflow and branch settings', () => {
  expect(() => defineRulesets({ version: 1, preset: 'Minimal' }, personal)).toThrow(
    'all check groups',
  );
  expect(() =>
    defineRulesets({ version: 1, branches: { integration: 'master' } }, personal),
  ).toThrow();
});

it.each(['merge', 'release', 'tag'])('requires an explicit resolved %s owner', (role) => {
  const roles: Record<string, string> = { ...organization.roles };
  delete roles[role];
  expect(() => defineRulesets(file, { ...organization, roles })).toThrow();
  expect(() =>
    defineRulesets(file, { ...organization, roles: { ...roles, [role]: 'missing' } }),
  ).toThrow('No verified owner');
});

it.each([0, -1, 1.25, '101', null, Number.MAX_SAFE_INTEGER + 1])(
  'rejects unsafe user and integration IDs %j',
  (id) => {
    expect(() =>
      defineRulesets(file, { ...personal, owners: [{ login: 'example', id }] }),
    ).toThrow();
    expect(() => defineRulesets(file, { ...personal, actionsAppId: id })).toThrow();
  },
);

it.each([
  null,
  {},
  { ...personal, scope: 'team' },
  { ...personal, owner: 'other' },
  { ...personal, owners: [] },
  { ...personal, owners: organization.owners },
  { ...personal, roles: { ...personal.roles, merge: '@Example' } },
  { ...personal, roles: { ...personal.roles, merge: 'example ' } },
  { ...personal, roles: { ...personal.roles, tag: ['example'] } },
  { ...personal, actor_type: 'OrganizationAdmin' },
  { ...personal, bypass_mode: 'exempt' },
  { ...organization, owner: 'EXAMPLE' },
  { ...organization, owners: [...organization.owners, { login: 'EXAMPLE', id: 404 }] },
  { ...organization, owners: [...organization.owners, { login: 'another', id: 101 }] },
  {
    ...organization,
    owners: [...organization.owners, { login: 'another', id: 501, actor_type: 'Team' }],
  },
])('rejects ambiguous identities and expanded authority %#', (input) => {
  expect(() => defineRulesets(file, input)).toThrow();
});

it('never evaluates accessors in operator input or owner lists', () => {
  let called = false;
  function access() {
    called = true;
    return 101;
  }
  const user = Object.defineProperty({ login: 'Example' }, 'id', { enumerable: true, get: access });
  const owners = Object.defineProperty([], '0', { enumerable: true, get: access });
  for (const records of [[user], owners]) {
    expect(() => defineRulesets(file, { ...personal, owners: records })).toThrow(
      'plain data field',
    );
  }
  expect(called).toBe(false);
});

it('rejects hidden permissions, inherited account data and incomplete lists', () => {
  const hidden = Object.defineProperty({ ...personal }, 'bypass_mode', { value: 'always' });
  const inherited: unknown = Object.create(personal);
  expect(() => defineRulesets(file, hidden)).toThrow();
  expect(() => defineRulesets(file, inherited)).toThrow();
  expect(() => defineRulesets(file, { ...personal, owners: new Array<unknown>(1) })).toThrow();
});
