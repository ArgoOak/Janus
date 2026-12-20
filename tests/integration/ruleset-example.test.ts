import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { renderRulesets } from '../../scripts/generate-rulesets.js';

it('renders the offline guide example with custom refs and separate owners', async () => {
  const files = await renderRulesets(
    readFileSync('examples/rulesets/janus.yml', 'utf8'),
    readFileSync('examples/rulesets/ruleset-bindings.yml', 'utf8'),
  );
  expect(files).toHaveLength(18);
  for (const scope of ['personal', 'organization']) {
    const prefix = 'rulesets/' + scope + '/';
    function find(name: string) {
      const entry = files.find((file) => file.path === prefix + name + '.json');
      if (!entry) throw new Error('Missing sample ' + name);
      return entry.policy;
    }
    const personal = scope === 'personal';
    const production = find('protect-master');
    expect(production.conditions.ref_name.include).toEqual(['refs/heads/stable']);
    const required = production.rules.find((rule) => rule.type === 'required_status_checks');
    expect(required?.parameters.required_status_checks).toContainEqual({
      context: 'janus-branch-policy-stable',
      integration_id: personal ? 901 : 902,
    });
    expect(find('protect-develop').conditions.ref_name.include).toEqual(['refs/heads/develop']);
    expect(find('restrict-tag-names').conditions.ref_name.exclude).toEqual(['refs/tags/rel-*']);
    expect(find('restrict-merge').bypass_actors).toEqual([
      { actor_type: 'User', actor_id: personal ? 101 : 201, bypass_mode: 'pull_request' },
    ]);
    for (const name of ['restrict-release-management', 'restrict-tag-creation']) {
      expect(find(name).bypass_actors).toEqual([
        { actor_type: 'User', actor_id: personal ? 101 : 202, bypass_mode: 'always' },
      ]);
    }
  }
});
