import {
  CHECKS,
  COMMIT_MODES,
  CONFIG_VERSION,
  LOCALES,
  PRESETS,
  type AuthorizedInputs,
  type ConfigFile,
  type ResolvedConfig,
} from '@janus/config';
import { executeRules, RuleRegistry, type JanusInput } from '@janus/core';
import type { ReportLocale } from '@janus/reporter';
import { describe, expect, expectTypeOf, it } from 'vitest';

describe('configuration contract', () => {
  it('keeps the v1 vocabulary stable and immutable', () => {
    expect(CONFIG_VERSION).toBe(1);
    expect(PRESETS).toEqual(['Minimal', 'Standard', 'Strict']);
    expect(COMMIT_MODES).toEqual(['Relaxed', 'Strict']);
    expect(LOCALES).toEqual(['en', 'zh-CN']);
    expect(CHECKS).toEqual([
      'branchName',
      'pullRequestSource',
      'pullRequestTitle',
      'commitMessage',
      'version',
      'tag',
      'files',
      'release',
    ]);
    for (const names of [PRESETS, COMMIT_MODES, LOCALES, CHECKS]) {
      expect(Object.isFrozen(names)).toBe(true);
    }
  });

  it('allows partial sections only in versioned files', () => {
    const minimal = { version: 1 } satisfies ConfigFile;
    const overrides = {
      ...minimal,
      preset: 'Standard',
      branches: { production: 'stable' },
      checks: { files: true },
      messages: { commitMode: 'Strict' },
    } satisfies ConfigFile;
    expectTypeOf(overrides).toMatchTypeOf<ConfigFile>();
    expectTypeOf(overrides).not.toMatchTypeOf<ResolvedConfig>();
    expectTypeOf<{ preset: 'Minimal' }>().not.toMatchTypeOf<ConfigFile>();
    expectTypeOf<{ version: 2 }>().not.toMatchTypeOf<ConfigFile>();
    expectTypeOf<{ version: 1; preset: 'Custom' }>().not.toMatchTypeOf<ConfigFile>();
    expectTypeOf<{ version: 1; checks: { files: string } }>().not.toMatchTypeOf<ConfigFile>();
    expectTypeOf<{ version: 1; messages: { commitMode: 'Off' } }>().not.toMatchTypeOf<ConfigFile>();
    expectTypeOf<ConfigFile['checks']>().toEqualTypeOf<
      Partial<ResolvedConfig['checks']> | undefined
    >();
  });

  it('limits caller inputs to the reporter locale', () => {
    expectTypeOf<AuthorizedInputs>().toEqualTypeOf<{ readonly locale?: ReportLocale }>();
    expectTypeOf<ResolvedConfig['locale']>().toEqualTypeOf<ReportLocale>();
  });

  it('passes complete, read-only settings to the core executor', () => {
    const config: ResolvedConfig = {
      version: 1,
      preset: 'Standard',
      locale: 'en',
      branches: { production: 'stable', integration: 'next', taskTypes: ['test'], maxLength: 80 },
      messages: { types: ['test'], titleMaxLength: 72, commitMode: 'Relaxed' },
      files: { sensitivePaths: ['private/'] },
      tags: { prefix: 'v' },
      checks: {
        branchName: true,
        pullRequestSource: true,
        pullRequestTitle: true,
        commitMessage: true,
        version: true,
        tag: true,
        files: true,
        release: true,
      },
    };
    const target = {
      name: 'next',
      repository: { id: '1', fullName: 'example/demo' },
      sha: 'a'.repeat(40),
    };
    const input: JanusInput<ResolvedConfig> = {
      config,
      event: { kind: 'branch', target, source: { ...target, name: 'test/example' } },
    };
    expectTypeOf(input.config.branches.taskTypes).toEqualTypeOf<readonly string[]>();
    expectTypeOf(input.config.files.sensitivePaths).toEqualTypeOf<readonly string[]>();
    expectTypeOf(input.config.checks).toEqualTypeOf<
      Readonly<Record<(typeof CHECKS)[number], boolean>>
    >();
    const registry = new RuleRegistry<ResolvedConfig>([
      {
        id: 'JANUS-BRANCH-001',
        name: 'Sample target check',
        events: ['branch'],
        evaluate: ({ config, event }) =>
          event.target.name === config.branches.integration
            ? { status: 'passed' }
            : { status: 'failed', reason: 'sample.target' },
      },
    ]);
    expect(executeRules(registry, input)).toEqual([{ id: 'JANUS-BRANCH-001', status: 'passed' }]);
  });
});
