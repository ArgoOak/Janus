import {
  CHECKS,
  loadTargetConfig,
  parseConfigYaml,
  resolveConfig,
  type AuthorizedInputs,
  type ConfigFile,
  type ResolvedConfig,
} from '@janus/config';
import { JANUS_ERRORS, JanusError } from '@janus/core';
import { formatDiagnostic, renderReports } from '@janus/reporter';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

describe('configuration resolution', () => {
  it('resolves a missing file and a version-only file to the same complete policy', async () => {
    const target = {
      repository: { id: '1', fullName: 'example/demo' },
      name: 'develop',
      sha: 'a'.repeat(40),
    };
    const file = await loadTargetConfig({ target }, () => Promise.resolve({ kind: 'missing' }));
    const config = resolveConfig(file);
    expectTypeOf(config).toEqualTypeOf<ResolvedConfig>();
    expect(config).toEqual(resolveConfig(parseConfigYaml('version: 1')));
    expect(config).toEqual({
      version: 1,
      preset: 'Standard',
      locale: 'en',
      branches: {
        production: 'master',
        integration: 'develop',
        maxLength: 100,
        taskTypes: ['feature', 'fix', 'refactor', 'docs', 'test', 'perf', 'build', 'ci', 'chore'],
      },
      messages: {
        titleMaxLength: 100,
        commitMode: 'Relaxed',
        types: [
          'feat',
          'fix',
          'docs',
          'style',
          'refactor',
          'perf',
          'test',
          'build',
          'ci',
          'chore',
          'revert',
          'release',
          'hotfix',
        ],
      },
      files: { sensitivePaths: [] },
      tags: { prefix: 'v' },
      checks: Object.fromEntries(CHECKS.map((key) => [key, true])),
    });
  });

  it('merges partial sections over preset values and respects explicit false', () => {
    const file = parseConfigYaml(
      [
        'version: 1',
        'preset: Minimal',
        'branches: {production: stable}',
        'checks: {files: true, branchName: false}',
        'tags: {prefix: rel-}',
      ].join('\n'),
    );
    const config = resolveConfig(file);
    expect(config.branches).toMatchObject({ production: 'stable', integration: 'develop' });
    expect(config.tags.prefix).toBe('rel-');
    expect(config.checks).toMatchObject({
      files: true,
      branchName: false,
      pullRequestSource: true,
      version: false,
    });
  });

  it('lets a trusted file override just one preset field', () => {
    const strict = { version: 1, preset: 'Strict' } as const;
    expect(resolveConfig({ ...strict, messages: { titleMaxLength: 72 } }).messages).toMatchObject({
      titleMaxLength: 72,
      commitMode: 'Strict',
    });
    expect(
      resolveConfig({ ...strict, messages: { commitMode: 'Relaxed' } }).messages.commitMode,
    ).toBe('Relaxed');
  });

  it('replaces lists, preserves empty paths and isolates every snapshot from its source', () => {
    const taskTypes = ['task'];
    const types = ['docs'];
    const sensitivePaths = ['private/'];
    const file = {
      version: 1,
      branches: { taskTypes },
      messages: { types },
      files: { sensitivePaths },
    } as const;
    const config = resolveConfig(file);
    taskTypes.push('new');
    types.push('feat');
    sensitivePaths.length = 0;
    expect(config.branches.taskTypes).toEqual(['task']);
    expect(config.messages.types).toEqual(['docs']);
    expect(config.files.sensitivePaths).toEqual(['private/']);
    expect(resolveConfig(file).files.sensitivePaths).toEqual([]);
    expect(resolveConfig(undefined).branches.taskTypes).not.toContain('task');
    for (const value of [
      config,
      config.checks,
      config.tags,
      config.branches,
      config.messages,
      config.files,
      config.branches.taskTypes,
      config.messages.types,
      config.files.sensitivePaths,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });

  it('applies only the caller locale after the file and forwards it to the reporter', () => {
    const file = parseConfigYaml('version: 1\nlocale: zh-CN\npreset: Strict');
    const original = resolveConfig(file, {});
    const config = resolveConfig(file, { locale: 'en' });
    expect(original.locale).toBe('zh-CN');
    expect(config).toEqual({ ...original, locale: 'en' });
    expect(
      renderReports([{ id: 'JANUS-PR-001', status: 'passed' }], config.locale).consoleText,
    ).toContain('ALLOW');
    expect(resolveConfig(undefined, { locale: 'zh-CN' }).locale).toBe('zh-CN');
  });

  it('does not invoke accessor properties in a section', () => {
    const get = vi.fn(() => false);
    const checks = Object.defineProperty({}, 'files', { get, enumerable: true });
    expect(() => resolveConfig({ version: 1, checks })).toThrow(
      expect.objectContaining(JANUS_ERRORS.invalidConfigFile),
    );
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    null,
    {},
    { version: 0 },
    { version: 1, checks: { files: undefined } },
    { version: 1, branches: { taskTypes: undefined } },
    { version: 1, preset: undefined },
    { version: 1, checks: Object.create({ files: false }) as unknown },
    { version: 1, preset: 'Unknown' },
    { version: 1, checks: { files: 'false' } },
  ])('rejects invalid programmatic file input (%#)', (file) => {
    expect(() => resolveConfig(file as unknown as ConfigFile)).toThrow(
      expect.objectContaining(JANUS_ERRORS.invalidConfigFile),
    );
  });
});

describe('authorized inputs', () => {
  it.each([
    null,
    [],
    'en',
    { locale: undefined },
    { locale: 'unsupported' },
    { preset: 'Minimal' },
    { locale: 'en', checks: { branchName: false } },
    { branches: { production: 'other' } },
    Object.create({ locale: 'zh-CN' }) as unknown,
    { [Symbol('extra')]: true },
    Object.defineProperty({}, 'checks', { value: { files: false } }),
  ])('blocks non-allowlisted input (%#)', (inputs) => {
    expect(() => resolveConfig(undefined, inputs as AuthorizedInputs)).toThrow(
      expect.objectContaining(JANUS_ERRORS.invalidConfigInputs),
    );
  });

  it('does not evaluate accessors or disclose private values', () => {
    const get = vi.fn(() => 'private-value');
    const inputs = Object.defineProperty({}, 'locale', { get, enumerable: true });
    try {
      resolveConfig(undefined, inputs);
      expect.fail('Expected invalid inputs to be rejected');
    } catch (error) {
      if (!(error instanceof JanusError)) throw error;
      expect(error.code).toBe('JANUS-ERR-CONFIG-009');
      expect(formatDiagnostic(error.code, 'zh-CN')).toContain('报告语言');
      expect(String(error)).not.toContain('private-value');
    }
    expect(get).not.toHaveBeenCalled();
  });
});
