import { CHECKS, parseConfigYaml, resolveConfig, type ConfigFile } from '@janus/config';
import { JANUS_ERRORS, JanusError, type JanusErrorInfo } from '@janus/core';
import { formatDiagnostic } from '@janus/reporter';
import { describe, expect, it } from 'vitest';

function reject(overrides: Omit<ConfigFile, 'version'>, expected: JanusErrorInfo) {
  const file = parseConfigYaml(JSON.stringify({ version: 1, ...overrides }));
  try {
    resolveConfig(file);
    expect.fail('Expected the resolved policy to be rejected');
  } catch (error) {
    if (!(error instanceof JanusError)) throw error;
    expect(error).toMatchObject(expected);
    expect(String(error) + JSON.stringify(error)).not.toContain('private-value');
    expect(formatDiagnostic(error.code)).toMatch(/[a-z]/i);
    expect(formatDiagnostic(error.code, 'zh-CN')).toMatch(/\p{Script=Han}/u);
  }
}

describe('effective branch policy', () => {
  it.each([
    'HEAD',
    'refs/heads/main',
    '-stable',
    'bad name',
    'topic..old',
    'main@{1}',
    'main.',
    'a/.hidden',
    'a/b.lock',
    'topic.lock/next',
    'a//b',
    '/main',
    'main/',
    'bad~',
    'bad^',
    'bad:',
    'bad?',
    'bad*',
    'bad[',
    'bad\\name',
    'a\tb',
  ])('rejects an invalid long-lived branch %j', (production) => {
    reject({ branches: { production } }, JANUS_ERRORS.invalidBranchName);
  });

  it.each(['release', 'hotfix', 'spike', 'New', 'a--b', 'a/b', '-fix', 'fix-', 'bad_type'])(
    'rejects a reserved or invalid ordinary task type %j',
    (type) => {
      reject({ branches: { taskTypes: ['task', type] } }, JANUS_ERRORS.invalidTaskType);
    },
  );

  it.each([
    { production: 'develop' },
    { integration: 'master' },
    { production: 'develop/next' },
    { integration: 'master/next' },
    { integration: 'feature' },
    { production: 'release/1.2.3' },
    { integration: 'hotfix' },
    { integration: 'spike/poc' },
    { production: 'work/live', taskTypes: ['work'] },
  ])('rejects overlapping names after defaults are applied (%#)', (branches) => {
    reject({ branches }, JANUS_ERRORS.branchConflict);
  });

  it.each([
    { maxLength: 12 },
    { maxLength: 13, production: 'long-production' },
    { maxLength: 13, taskTypes: ['very-long-task'] },
  ])('ensures each enabled branch format can fit (%#)', (branches) => {
    reject({ branches }, JANUS_ERRORS.branchLimitConflict);
  });

  it('accepts exact length limits, sibling paths and similar prefixes', () => {
    const config = resolveConfig({
      version: 1,
      branches: {
        production: 'team/main',
        integration: 'team/next',
        taskTypes: ['team-tools', 'feature-abc'],
        maxLength: 13,
      },
      messages: { types: ['feat', 'test-2'], titleMaxLength: 9 },
    });
    expect(config.branches.maxLength).toBe('release/0.0.0'.length);
    expect(config.messages.titleMaxLength).toBe('test-2: x'.length);
  });
});

describe('effective message, path and tag policy', () => {
  it.each(['not valid', 'feat(scope)', 'fix!', 'feat:', 'bad--type', 'Docs'])(
    'rejects invalid message type %j',
    (type) => {
      reject({ messages: { types: [type] } }, JANUS_ERRORS.invalidMessageType);
    },
  );

  it('checks title capacity against the longest configured type', () => {
    reject(
      { messages: { types: ['fix', 'feature'], titleMaxLength: 9 } },
      JANUS_ERRORS.titleLimitConflict,
    );
  });

  it.each([
    '/',
    '/root',
    'C:/private-value',
    'c:local',
    'dir\\file',
    '..',
    '../secret',
    'a/../b',
    'a/./b',
    './',
    'a//b',
    'a//',
    'a\nb',
  ])('rejects a non-relative or ambiguous path %j', (path) => {
    reject({ files: { sensitivePaths: [path] } }, JANUS_ERRORS.invalidSensitivePath);
  });

  it.each(['refs/tags/v', '-v', 'bad v', 'v..', './', 'v.lock/', '/v', 'v*'])(
    'rejects prefix %j when combined with a version',
    (prefix) => {
      reject({ tags: { prefix } }, JANUS_ERRORS.invalidTagPrefix);
    },
  );

  it('retains relative directories, Unicode, spaces and a nested tag prefix', () => {
    const sensitivePaths = ['.github/workflows/', '项目/文档 1.md', 'name..txt'];
    const config = resolveConfig({
      version: 1,
      files: { sensitivePaths },
      tags: { prefix: 'project/v' },
    });
    expect(config.files.sensitivePaths).toEqual(sensitivePaths);
    expect(config.tags.prefix).toBe('project/v');
  });
});

describe('check selection after merging', () => {
  it('blocks the last disabled group even when only two overrides are present', () => {
    reject(
      { preset: 'Minimal', checks: { branchName: false, pullRequestSource: false } },
      JANUS_ERRORS.noEnabledChecks,
    );
  });

  it('rejects an explicitly empty policy with the default preset', () => {
    reject(
      { checks: Object.fromEntries(CHECKS.map((key) => [key, false])) },
      JANUS_ERRORS.noEnabledChecks,
    );
  });

  it('does not enforce capacities for disabled checks or require unrelated groups', () => {
    const config = resolveConfig({
      version: 1,
      preset: 'Minimal',
      branches: { maxLength: 1 },
      messages: { titleMaxLength: 1 },
      checks: { branchName: false },
    });
    expect(CHECKS.filter((key) => config.checks[key])).toEqual(['pullRequestSource']);
  });
});
