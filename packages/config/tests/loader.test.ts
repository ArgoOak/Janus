import { Buffer } from 'node:buffer';
import { loadTargetConfig, parseConfigYaml, type ConfigReader } from '@janus/config';
import { JANUS_ERRORS, JanusError, type JanusErrorInfo, type PullRequestEvent } from '@janus/core';
import { formatDiagnostic } from '@janus/reporter';
import { describe, expect, it, vi } from 'vitest';

function rejectsConfig(source: string, info: JanusErrorInfo) {
  try {
    parseConfigYaml(source);
    expect.fail('The file should have been rejected');
  } catch (error) {
    expect(error).toBeInstanceOf(JanusError);
    expect(error).toMatchObject(info);
    expect(String(error) + JSON.stringify(error)).not.toContain('private-value');
  }
}

describe('YAML configuration', () => {
  it('validates one target document without inserting defaults or reading another file', () => {
    const input = [
      '\uFEFF---',
      'version: 1 # target configuration',
      'locale: zh-CN',
      'branches: { taskTypes: [feat, fix] }',
      'checks: { files: false }',
      'files:',
      '  sensitivePaths:',
      '    - "示例/"',
      '    - "literal: & * ! <<"',
      '...',
    ].join('\r\n');
    expect(parseConfigYaml(input)).toEqual({
      version: 1,
      locale: 'zh-CN',
      branches: { taskTypes: ['feat', 'fix'] },
      checks: { files: false },
      files: { sensitivePaths: ['示例/', 'literal: & * ! <<'] },
    });
    expect(parseConfigYaml('version: 1')).toEqual({ version: 1 });
  });

  it('limits UTF-8 bytes before parsing', () => {
    const prefix = 'version: 1\n# 示例';
    const boundary = prefix + 'x'.repeat(65536 - Buffer.byteLength(prefix));
    expect(parseConfigYaml(boundary)).toEqual({ version: 1 });
    rejectsConfig(boundary + 'x', JANUS_ERRORS.configTooLarge);
  });

  it.each([
    ['non-text input', null as unknown as string],
    ['unclosed flow collection', 'version: 1\nchecks: [private-value'],
    ['duplicate key', 'version: 1\nversion: 1'],
    ['duplicate nested key', 'version: 1\nchecks: {files: true, "files": false}'],
    ['second document', 'version: 1\n---\nversion: 1'],
    ['empty trailing document', 'version: 1\n---'],
    ['older YAML directive', '%YAML 1.1\n---\nversion: 1'],
    ['custom tag', 'version: !private-value 1'],
    ['explicit scalar tag', 'version: !!int 1'],
    ['anchor', 'version: &v 1'],
    ['alias', 'version: 1\ntags: {prefix: *v}'],
    ['recursive alias', 'version: 1\nfiles: &files [*files]'],
    ['merge key', 'version: 1\nchecks: {<<: {files: false}}'],
    ['collection key', 'version: 1\n? [complex]\n: key'],
    ['non-string key', 'version: 1\n42: false'],
    ['deep nesting', 'version: 1\nfiles: [[[[[[[[[[[]]]]]]]]]]]'],
    ['raw null byte', 'version: 1\n# \0'],
    ['escaped null byte', 'version: 1\ntags: {prefix: "v\\0"}'],
  ])('rejects %s', (_, source) => rejectsConfig(source, JANUS_ERRORS.invalidYaml));

  it.each([
    '',
    '# no configuration',
    'null',
    '{}',
    '[]',
    'version: "1"',
    'version: 2',
    'version: 1\nextra: private-value',
    'version: 1\n__proto__: {files: true}',
    'version: 1\nchecks: {files: off}',
    'version: 1\nchecks: {files: "false"}',
    'version: 1\nbranches: {maxLength: 0}',
    'version: 1\nmessages: {types: [docs, docs]}',
  ])('blocks a document outside the v1 schema (%#)', (source) => {
    rejectsConfig(source, JANUS_ERRORS.invalidConfigFile);
  });
});

const target = {
  name: 'develop',
  sha: 'a'.repeat(40),
  repository: { id: '9007199254740993', fullName: 'example/demo' },
};

describe('target configuration read', () => {
  it.each([target.repository.id, '42'])(
    'uses only the target snapshot for PR source %s',
    async (id) => {
      const event: PullRequestEvent = {
        kind: 'pull_request',
        target,
        number: 1,
        title: 'test',
        source: {
          name: 'test/other',
          sha: 'b'.repeat(40),
          repository: { id, fullName: 'example/demo' },
        },
      };
      const read = vi
        .fn<ConfigReader>()
        .mockResolvedValue({ kind: 'found', text: 'version: 1\npreset: Strict' });
      await expect(loadTargetConfig(event, read)).resolves.toEqual({
        version: 1,
        preset: 'Strict',
      });
      expect(read.mock.calls).toEqual([
        [{ repositoryId: target.repository.id, sha: target.sha, path: '.github/janus.yml' }],
      ]);
    },
  );

  it('returns undefined only for a confirmed missing file', async () => {
    const read = vi.fn<ConfigReader>().mockResolvedValue({ kind: 'missing' });
    await expect(
      loadTargetConfig({ target: { ...target, sha: 'a'.repeat(64) } }, read),
    ).resolves.toBeUndefined();
    read.mockResolvedValue({ kind: 'found', text: '' });
    await expect(loadTargetConfig({ target }, read)).rejects.toMatchObject(
      JANUS_ERRORS.invalidConfigFile,
    );
    read.mockResolvedValue({ kind: 'found', text: 'version: [' });
    await expect(loadTargetConfig({ target }, read)).rejects.toMatchObject(
      JANUS_ERRORS.invalidYaml,
    );
  });

  it.each([
    { ...target, sha: 'develop' },
    { ...target, sha: 'b'.repeat(7) },
    { ...target, repository: { ...target.repository, id: '01' } },
  ])('refuses an unpinned or invalid target before reading (%#)', async (invalid) => {
    const read = vi.fn<ConfigReader>();
    await expect(loadTargetConfig({ target: invalid }, read)).rejects.toMatchObject(
      JANUS_ERRORS.configReadFailed,
    );
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps reader errors private and never retries against the source', async () => {
    const read = vi.fn<ConfigReader>().mockRejectedValue(new Error('private-value'));
    expect.assertions(5);
    try {
      await loadTargetConfig({ target }, read);
    } catch (error) {
      if (!(error instanceof JanusError)) throw error;
      expect(error).toMatchObject(JANUS_ERRORS.configReadFailed);
      expect(String(error) + JSON.stringify(error)).not.toContain('private-value');
      expect(formatDiagnostic(error.code)).toContain('.github/janus.yml');
      expect(formatDiagnostic(error.code, 'zh-CN')).toContain('目标仓库');
    }
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, { kind: 'unexpected' }, { kind: 'found', text: null }])(
    'rejects malformed reader responses (%#)',
    async (result) => {
      const read = vi
        .fn<ConfigReader>()
        .mockResolvedValue(result as unknown as Awaited<ReturnType<ConfigReader>>);
      await expect(loadTargetConfig({ target }, read)).rejects.toMatchObject(
        JANUS_ERRORS.configReadFailed,
      );
    },
  );
});
