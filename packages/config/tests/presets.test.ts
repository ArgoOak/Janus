import { readFileSync } from 'node:fs';
import {
  CONFIG_VERSION,
  PRESETS,
  parseConfigYaml,
  resolveConfig,
  type CommitMode,
  type Preset,
  type ResolvedConfig,
} from '@janus/config';
import { describe, expect, it } from 'vitest';

const allChecks = {
  branchName: true,
  pullRequestSource: true,
  pullRequestTitle: true,
  commitMessage: true,
  version: true,
  tag: true,
  files: true,
  release: true,
};

const expected: Record<Preset, { checks: ResolvedConfig['checks']; mode: CommitMode }> = {
  Minimal: {
    mode: 'Relaxed',
    checks: {
      branchName: true,
      pullRequestSource: true,
      pullRequestTitle: false,
      commitMessage: false,
      version: false,
      tag: false,
      files: false,
      release: false,
    },
  },
  Standard: { mode: 'Relaxed', checks: allChecks },
  Strict: { mode: 'Strict', checks: allChecks },
};

function readPreset(preset: Preset) {
  const url = new URL(`../../../configs/${preset.toLowerCase()}.yml`, import.meta.url);
  return parseConfigYaml(readFileSync(url, 'utf8'));
}

describe('repository preset files', () => {
  it.each(PRESETS)('%s selects the built-in policy without pinning overrides', (preset) => {
    const file = readPreset(preset);
    expect(file).toStrictEqual({ version: CONFIG_VERSION, preset });
    const config = resolveConfig(file);
    const baseline = resolveConfig(undefined);
    expect(config).toStrictEqual({
      ...baseline,
      preset,
      checks: expected[preset].checks,
      messages: { ...baseline.messages, commitMode: expected[preset].mode },
    });
  });

  it('uses Standard for both a missing file and an omitted preset', () => {
    const standard = resolveConfig(readPreset('Standard'));
    expect(resolveConfig(undefined)).toStrictEqual(standard);
    expect(resolveConfig(parseConfigYaml('version: 1'))).toStrictEqual(standard);
  });

  it.each(PRESETS)('%s keeps local overrides isolated from later resolutions', (preset) => {
    const file = readPreset(preset);
    const before = resolveConfig(file);
    const overrides = {
      ...file,
      checks: { files: !before.checks.files },
      messages: { titleMaxLength: 72 },
    };
    const customized = resolveConfig(overrides, { locale: 'zh-CN' });
    expect(customized).toStrictEqual({
      ...before,
      locale: 'zh-CN',
      checks: { ...before.checks, files: !before.checks.files },
      messages: { ...before.messages, titleMaxLength: 72 },
    });
    expect(resolveConfig(file)).toStrictEqual(before);
  });

  it.each(['minimal', 'STANDARD', 'strict', 'Custom'])('rejects an unknown preset %s', (name) => {
    expect(() => parseConfigYaml(`version: 1\npreset: ${name}\n`)).toThrow(
      expect.objectContaining({ code: 'JANUS-ERR-CONFIG-007' }),
    );
  });
});
