import { resolveConfig, type ConfigFile } from '@janus/config';

type Role = 'merge' | 'release' | 'tag';
type Scope = 'personal' | 'organization';

export interface RulesetBindings {
  readonly scope: Scope;
  readonly owner: string;
  readonly owners: readonly { readonly login: string; readonly id: number }[];
  readonly roles: Readonly<Record<Role, string>>;
  readonly actionsAppId: number;
}

type Bypass = {
  readonly actor_type: 'User';
  readonly actor_id: number;
  readonly bypass_mode: 'pull_request' | 'always';
};

type Rule =
  | { type: 'creation' | 'deletion' | 'non_fast_forward' }
  | { type: 'update'; parameters: { update_allows_fetch_and_merge: false } }
  | {
      type: 'pull_request';
      parameters: {
        allowed_merge_methods: ('merge' | 'squash')[];
        dismiss_stale_reviews_on_push: false;
        require_code_owner_review: false;
        require_last_push_approval: false;
        required_approving_review_count: 0;
        required_review_thread_resolution: true;
      };
    }
  | {
      type: 'required_status_checks';
      parameters: {
        required_status_checks: { context: string; integration_id: number }[];
        strict_required_status_checks_policy: boolean;
        do_not_enforce_on_create: false;
      };
    };

export interface RulesetPolicy {
  readonly name: string;
  readonly target: 'branch' | 'tag';
  readonly conditions: { ref_name: { include: string[]; exclude: string[] } };
  readonly rules: Rule[];
  readonly bypass_actors: Bypass[];
}

function dataField(record: object, key: string): unknown {
  const field = Object.getOwnPropertyDescriptor(record, key);
  if (!field?.enumerable || !('value' in field))
    throw new Error('Expected a plain data field for ' + key);
  return field.value;
}

function fields(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) ||
    Reflect.ownKeys(input).length !== keys.length
  )
    throw new Error('Expected exactly these fields: ' + keys.join(', '));
  return Object.fromEntries(keys.map((key) => [key, dataField(input, key)]));
}

function login(value: unknown): string {
  if (typeof value !== 'string' || value.length > 39 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(value))
    throw new Error('Expected a GitHub login without @ or whitespace.');
  return value.toLowerCase();
}

function positiveId(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw new Error('Expected a positive safe integer for ' + field);
  return value;
}

/** Only trusted operator data can assign access. No user names or IDs come from PRs. */
function resolveBindings(input: unknown) {
  const data = fields(input, ['scope', 'owner', 'owners', 'roles', 'actionsAppId']);
  if (data.scope !== 'personal' && data.scope !== 'organization')
    throw new Error('Expected personal or organization scope.');
  const owner = login(data.owner);
  if (
    !Array.isArray(data.owners) ||
    !data.owners.length ||
    Reflect.ownKeys(data.owners).length !== data.owners.length + 1
  )
    throw new Error('Supply verified repository or organization owners.');
  const people = new Map<string, number>();
  const ids = new Set<number>();
  for (let index = 0; index < data.owners.length; index++) {
    const entry = dataField(data.owners, String(index));
    const user = fields(entry, ['login', 'id']);
    const name = login(user.login);
    const id = positiveId(user.id, 'user ID');
    if (people.has(name) || ids.has(id)) throw new Error('Ambiguous owner login or ID.');
    if (data.scope === 'personal' ? name !== owner : name === owner)
      throw new Error('Owner identity conflicts with repository scope.');
    people.set(name, id);
    ids.add(id);
  }
  const roles = fields(data.roles, ['merge', 'release', 'tag']);
  function actor(role: Role): Bypass {
    const id = people.get(login(roles[role]));
    if (!id) throw new Error('No verified owner for ' + role);
    return {
      actor_type: 'User',
      actor_id: id,
      bypass_mode: role === 'merge' ? 'pull_request' : 'always',
    };
  }
  return {
    merge: actor('merge'),
    release: actor('release'),
    tag: actor('tag'),
    appId: positiveId(data.actionsAppId, 'GitHub Actions app ID'),
  };
}

function policy(
  name: string,
  target: RulesetPolicy['target'],
  include: string[],
  rules: Rule[],
  bypass?: Bypass,
  exclude: string[] = [],
): RulesetPolicy {
  return {
    name,
    target,
    conditions: { ref_name: { include, exclude } },
    rules,
    bypass_actors: bypass ? [bypass] : [],
  };
}

function update(): Rule {
  return { type: 'update', parameters: { update_allows_fetch_and_merge: false } };
}

function protect(branch: string, production: boolean, appId: number): RulesetPolicy {
  const contexts = ['janus-branch-policy-' + branch, 'janus-governance', 'janus-quality'];
  return policy(
    production ? 'protect-master' : 'protect-develop',
    'branch',
    ['refs/heads/' + branch],
    [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      {
        type: 'pull_request',
        parameters: {
          allowed_merge_methods: production ? ['merge'] : ['merge', 'squash'],
          dismiss_stale_reviews_on_push: false,
          require_code_owner_review: false,
          require_last_push_approval: false,
          required_approving_review_count: 0,
          required_review_thread_resolution: true,
        },
      },
      {
        type: 'required_status_checks',
        parameters: {
          required_status_checks: contexts.map((context) => ({ context, integration_id: appId })),
          strict_required_status_checks_policy: production,
          do_not_enforce_on_create: false,
        },
      },
    ],
  );
}

/** Build a complete policy in memory. File generation and activation are separate operations. */
export function defineRulesets(
  file: ConfigFile | undefined,
  bindings: unknown,
): readonly RulesetPolicy[] {
  const { branches, tags, checks } = resolveConfig(file);
  if (!Object.values(checks).every(Boolean))
    throw new Error('The complete Janus workflows require all check groups to be enabled.');
  const actors = resolveBindings(bindings);
  const longLived = [branches.production, branches.integration].map((name) => 'refs/heads/' + name);
  const managed = ['refs/heads/release/*', 'refs/heads/hotfix/*'];
  const allowed = [...branches.taskTypes, 'spike'].map((type) => 'refs/heads/' + type + '/*');
  const versions = 'refs/tags/' + tags.prefix + '*';
  return [
    protect(branches.production, true, actors.appId),
    protect(branches.integration, false, actors.appId),
    policy('restrict-branch-names', 'branch', ['~ALL'], [{ type: 'creation' }], undefined, [
      ...allowed,
      ...managed,
    ]),
    policy(
      'restrict-release-management',
      'branch',
      [...managed],
      [{ type: 'creation' }, update(), { type: 'deletion' }],
      actors.release,
    ),
    policy('protect-release-history', 'branch', managed, [{ type: 'non_fast_forward' }]),
    policy('restrict-merge', 'branch', longLived, [update()], actors.merge),
    policy('restrict-tag-names', 'tag', ['~ALL'], [{ type: 'creation' }], undefined, [versions]),
    policy('restrict-tag-creation', 'tag', [versions], [{ type: 'creation' }], actors.tag),
    policy('protect-tag-history', 'tag', [versions], [update(), { type: 'deletion' }]),
  ];
}
