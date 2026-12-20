import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkRulesets } from '../../scripts/check-rulesets.js';
import { expectedRulesets, generateRulesets } from '../../scripts/generate-rulesets.js';

it('restores both the trusted bindings and exact ruleset bytes after a source change', async () => {
  const root = mkdtempSync(join(tmpdir(), 'janus-recovery-'));
  try {
    const bindings = 'configs/ruleset-bindings.yml';
    const files = await expectedRulesets('.');
    const paths = ['.github/janus.yml', bindings, ...files.map(({ path }) => path)];
    const baseline = paths.map((path) => ({ path, bytes: readFileSync(path) }));
    for (const dir of ['.github', 'configs', 'rulesets/personal', 'rulesets/organization']) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    for (const { path, bytes } of baseline) writeFileSync(join(root, path), bytes);
    const differences = () =>
      baseline
        .filter(({ path, bytes }) => !readFileSync(join(root, path)).equals(bytes))
        .map(({ path }) => path)
        .sort();
    expect(await checkRulesets(root)).toBe(18);

    // A consistent rebuild cannot establish trust in a modified input.
    const input = join(root, bindings);
    const original = readFileSync(input);
    const changed = original
      .toString('utf8')
      .replace(/actionsAppId: \d+/g, 'actionsAppId: 987654321');
    writeFileSync(input, changed);
    await expect(checkRulesets(root)).rejects.toThrow('required check');
    expect(await generateRulesets(root)).toEqual({ total: 18, changed: 4 });
    expect(await checkRulesets(root)).toBe(18);
    expect(differences()).toEqual([
      bindings,
      'rulesets/organization/protect-develop.json',
      'rulesets/organization/protect-master.json',
      'rulesets/personal/protect-develop.json',
      'rulesets/personal/protect-master.json',
    ]);

    writeFileSync(input, original);
    expect(await generateRulesets(root)).toEqual({ total: 18, changed: 4 });
    expect(differences()).toEqual([]);
    expect(await checkRulesets(root)).toBe(18);
    expect(await generateRulesets(root)).toEqual({ total: 18, changed: 0 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
