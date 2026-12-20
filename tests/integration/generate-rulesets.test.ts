import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { afterEach, expect, it } from 'vitest';
import { generateRulesets, renderRulesets } from '../../scripts/generate-rulesets.js';

const config = 'version: 1\npreset: Standard\n';
function binding(login: string, id: number, app: number) {
  return {
    owners: [{ login, id }],
    roles: { merge: login, release: login, tag: login },
    actionsAppId: app,
  };
}
const personal = { scope: 'personal', owner: 'Owner', ...binding('Owner', 101, 400) };
const organization = { scope: 'organization', owner: 'Example', ...binding('Admin', 202, 500) };
const source = stringify({ personal, organization });
const temp: string[] = [];
afterEach(() => {
  for (const root of temp.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(text = source) {
  const root = mkdtempSync(join(tmpdir(), 'janus-rulesets-'));
  temp.push(root);
  mkdirSync(join(root, 'configs'));
  mkdirSync(join(root, '.github'));
  writeFileSync(join(root, '.github/janus.yml'), config);
  writeFileSync(join(root, 'configs/ruleset-bindings.yml'), text);
  return root;
}

it('renders two separate disabled bundles without installation metadata', async () => {
  const files = await renderRulesets(config, source);
  expect(files).toHaveLength(18);
  expect(new Set(files.map((f) => f.path)).size).toBe(18);
  for (const { policy, path, content } of files) {
    const first = path.startsWith('rulesets/personal/');
    expect(path).toBe(
      'rulesets/' + (first ? 'personal' : 'organization') + '/' + policy.name + '.json',
    );
    expect(JSON.parse(content)).toEqual({ ...policy, enforcement: 'disabled' });
    expect(content.endsWith('\n')).toBe(true);
    expect(content).not.toContain('\r');
    for (const actor of policy.bypass_actors) expect(actor.actor_id).toBe(first ? 101 : 202);
    for (const rule of policy.rules) {
      if (rule.type === 'required_status_checks') {
        for (const check of rule.parameters.required_status_checks)
          expect(check.integration_id).toBe(first ? 400 : 500);
      }
    }
  }
});

it('writes only expected changes, keeps unrelated files and is reproducible', async () => {
  const root = fixture();
  expect(await generateRulesets(root)).toEqual({ total: 18, changed: 18 });
  const stale = join(root, 'rulesets/personal/restrict-merge.json');
  const original = readFileSync(stale);
  const note = join(root, 'rulesets/notes.md');
  writeFileSync(note, 'retain');
  expect((await generateRulesets(root)).changed).toBe(0);
  writeFileSync(stale, '{}');
  expect((await generateRulesets(root)).changed).toBe(1);
  expect(readFileSync(stale).equals(original)).toBe(true);
  expect(readFileSync(note, 'utf8')).toBe('retain');
});

it('validates the last target before changing the first one', async () => {
  const root = fixture();
  mkdirSync(join(root, 'rulesets/organization/protect-tag-history.json'), { recursive: true });
  await expect(generateRulesets(root)).rejects.toThrow('regular');
  expect(existsSync(join(root, 'rulesets/personal'))).toBe(false);
});

it.each([
  stringify({ personal }),
  stringify({ personal, organization: personal }),
  stringify({ personal, organization, other: personal }),
  stringify({ personal, organization: { ...organization, owners: [] } }),
  source + 'personal: {}\n',
  source + '---\n{}\n',
  'personal: &p {}\norganization: *p\n',
  'x'.repeat(65537),
])('rejects invalid binding document %# before writing either scope', async (text) => {
  const root = fixture(text);
  await expect(generateRulesets(root)).rejects.toThrow();
  expect(existsSync(join(root, 'rulesets'))).toBe(false);
});
