import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseConfigYaml } from '@janus/config';
import { format } from 'prettier';
import { parseDocument } from 'yaml';
import { defineRulesets, type RulesetPolicy } from './ruleset-policy.ts';

export const scopes = ['personal', 'organization'] as const;

export interface RulesetFile {
  readonly path: string;
  readonly policy: RulesetPolicy;
  readonly content: string;
}

function readBindings(text: string) {
  if (Buffer.byteLength(text) > 65536) throw new Error('Ruleset bindings exceed 64 KiB.');
  const doc = parseDocument(text, { strict: true, uniqueKeys: true, version: '1.2' });
  if (doc.errors.length || doc.warnings.length || doc.directives.yaml.version !== '1.2')
    throw new Error('Expected one unambiguous YAML 1.2 bindings document.');
  const input: unknown = doc.toJS({ maxAliasCount: 0 });
  if (
    !input ||
    typeof input !== 'object' ||
    Object.keys(input).length !== scopes.length ||
    !('personal' in input) ||
    !('organization' in input)
  )
    throw new Error('Provide personal and organization bindings.');
  for (const scope of scopes) {
    const entry = input[scope];
    if (!entry || typeof entry !== 'object' || !('scope' in entry) || entry.scope !== scope)
      throw new Error('Mismatched bindings for ' + scope);
  }
  return input;
}

/** Resolve both scopes before writing anything. Never activate rules or look up identities. */
export async function renderRulesets(
  configText: string,
  bindingsText: string,
): Promise<RulesetFile[]> {
  const config = parseConfigYaml(configText);
  const bindings = readBindings(bindingsText);
  const files: RulesetFile[] = [];
  for (const scope of scopes) {
    const policies = defineRulesets(config, bindings[scope]);
    for (const policy of policies) {
      const path = 'rulesets/' + scope + '/' + policy.name + '.json';
      const content = await format(JSON.stringify({ ...policy, enforcement: 'disabled' }), {
        parser: 'json',
        printWidth: 100,
        endOfLine: 'lf',
      });
      files.push({ path, policy, content });
    }
  }
  return files;
}

export function expectedRulesets(root: string) {
  return renderRulesets(
    readFileSync(join(root, '.github/janus.yml'), 'utf8'),
    readFileSync(join(root, 'configs/ruleset-bindings.yml'), 'utf8'),
  );
}

export async function generateRulesets(root: string) {
  const files = await expectedRulesets(root);
  for (const dir of ['rulesets', ...scopes.map((scope) => 'rulesets/' + scope)]) {
    const info = lstatSync(join(root, dir), { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw new Error('Expected a regular directory at ' + dir);
  }
  const changed = files.filter(({ path, content }) => {
    const target = join(root, path);
    const info = lstatSync(target, { throwIfNoEntry: false });
    if (!info) return true;
    if (!info.isFile() || info.nlink !== 1)
      throw new Error('Expected a regular, unlinked file at ' + path);
    return !readFileSync(target).equals(Buffer.from(content));
  });
  for (const { path, content } of changed) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return { total: files.length, changed: changed.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await generateRulesets(resolve(import.meta.dirname, '..'));
  console.log(
    'Generated ' + result.total + ' disabled rulesets. Files changed: ' + result.changed + '.',
  );
}
