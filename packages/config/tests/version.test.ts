import {
  CONFIG_VERSION,
  loadTargetConfig,
  parseConfigYaml,
  resolveConfig,
  type ConfigFile,
  type ConfigReader,
} from '@janus/config';
import { JANUS_ERRORS, JanusError } from '@janus/core';
import { formatDiagnostic } from '@janus/reporter';
import { describe, expect, it, vi } from 'vitest';

const target = {
  name: 'develop',
  sha: 'a'.repeat(40),
  repository: { id: '1', fullName: 'example/demo' },
};

describe('configuration format compatibility', () => {
  it('preserves v1 overrides and does not confuse the version check with the format version', () => {
    const file = parseConfigYaml('version: 1\nchecks: {version: false}\nlocale: zh-CN');
    const config = resolveConfig(file);
    expect(config.version).toBe(CONFIG_VERSION);
    expect(config.checks.version).toBe(false);
    expect(config.locale).toBe('zh-CN');
  });

  it.each([null, false, '1', '1.0.0', 'v1', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, [], {}])(
    'rejects malformed version data in both entry points (%#)',
    (version) => {
      const raw = { version };
      const expected = JANUS_ERRORS.invalidConfigFile;
      expect(() => parseConfigYaml(JSON.stringify(raw))).toThrow(expect.objectContaining(expected));
      expect(() => resolveConfig(raw as unknown as ConfigFile)).toThrow(
        expect.objectContaining(expected),
      );
    },
  );

  it.each([2, Number.MAX_SAFE_INTEGER])(
    'blocks unsupported version %s before v1 field validation',
    (version) => {
      const raw = { version, future: ['private-value'], branches: { production: 'develop' } };
      const expected = JANUS_ERRORS.unsupportedConfigVersion;
      expect(() => parseConfigYaml('version: ' + version)).toThrow(
        expect.objectContaining(expected),
      );
      expect(() => parseConfigYaml(JSON.stringify(raw))).toThrow(expect.objectContaining(expected));
      expect(() => resolveConfig(raw as unknown as ConfigFile)).toThrow(
        expect.objectContaining(expected),
      );
      expect(() => resolveConfig({ version } as ConfigFile)).toThrow(
        expect.objectContaining(expected),
      );
    },
  );

  it('does not read a version getter', () => {
    const get = vi.fn(() => 1);
    const file = Object.defineProperty({}, 'version', { get, enumerable: true });
    expect(() => resolveConfig(file as ConfigFile)).toThrow(
      expect.objectContaining(JANUS_ERRORS.invalidConfigFile),
    );
    expect(get).not.toHaveBeenCalled();
  });

  it('keeps YAML-level failures ahead of format selection', () => {
    expect(() => parseConfigYaml('version: 2\nversion: 1')).toThrow(
      expect.objectContaining(JANUS_ERRORS.invalidYaml),
    );
  });

  it('distinguishes a missing target file from a present file without a version', async () => {
    const read = vi
      .fn<ConfigReader>()
      .mockResolvedValueOnce({ kind: 'missing' })
      .mockResolvedValueOnce({ kind: 'found', text: 'preset: Strict' });
    expect(resolveConfig(await loadTargetConfig({ target }, read))).toMatchObject({
      version: 1,
      preset: 'Standard',
    });
    await expect(loadTargetConfig({ target }, read)).rejects.toMatchObject(
      JANUS_ERRORS.invalidConfigFile,
    );
  });

  it('propagates unsupported versions without fallback, retries or private data in diagnostics', async () => {
    const read = vi
      .fn<ConfigReader>()
      .mockResolvedValue({ kind: 'found', text: 'version: 2\nunknown: private-value' });
    try {
      const file = await loadTargetConfig({ target }, read);
      resolveConfig(file);
      expect.fail('Expected target configuration to be rejected');
    } catch (error) {
      if (!(error instanceof JanusError)) throw error;
      expect(error.code).toBe('JANUS-ERR-CONFIG-019');
      expect(String(error) + JSON.stringify(error)).not.toContain('private-value');
      expect(formatDiagnostic(error.code)).toContain('version 1');
      expect(formatDiagnostic(error.code, 'zh-CN')).toContain('配置版本 1');
    }
    expect(read).toHaveBeenCalledTimes(1);
  });
});
