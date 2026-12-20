import {
  CHECKS,
  COMMIT_MODES,
  CONFIG_VERSION,
  LOCALES,
  PRESETS,
  type ConfigFile,
} from '@janus/config';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, expectTypeOf, it } from 'vitest';
import schema from '../../../schemas/janus.schema.json' with { type: 'json' };

const validate = new Ajv2020({ strict: true, ownProperties: true }).compile(schema);

describe('Janus v1 repository configuration schema', () => {
  it('tracks the public file model and vocabulary', () => {
    const { properties } = schema;
    expectTypeOf<keyof typeof properties>().toEqualTypeOf<keyof ConfigFile>();
    type Sections = Omit<ConfigFile, 'version' | 'preset' | 'locale'>;
    type Properties = typeof properties;
    type SchemaFields = { [K in keyof Sections]-?: keyof Properties[K]['properties'] };
    type ModelFields = { [K in keyof Sections]-?: keyof NonNullable<Sections[K]> };
    expectTypeOf<SchemaFields>().toEqualTypeOf<ModelFields>();
    expect(properties.version.const).toBe(CONFIG_VERSION);
    expect(properties.preset.enum).toEqual(PRESETS);
    expect(properties.locale.enum).toEqual(LOCALES);
    expect(properties.messages.properties.commitMode.enum).toEqual(COMMIT_MODES);
    expect(Object.keys(properties.checks.properties)).toEqual([...CHECKS]);
  });

  it('accepts partial input without inserting defaults or coercing values', () => {
    const input = { version: 1, checks: { files: false } } satisfies ConfigFile;
    expect(validate({ version: 1 })).toBe(true);
    expect(validate(input)).toBe(true);
    expect(input).toEqual({ version: 1, checks: { files: false } });
    expect(validate({ version: 1, files: { sensitivePaths: [] } })).toBe(true);
  });

  it('accepts a complete file with project-specific settings', () => {
    const example = {
      version: 1,
      preset: 'Strict',
      locale: 'zh-CN',
      branches: {
        production: 'stable',
        integration: 'next',
        taskTypes: ['feat', 'fix'],
        maxLength: 100,
      },
      messages: { types: ['feat', 'docs'], titleMaxLength: 72, commitMode: 'Relaxed' },
      files: { sensitivePaths: ['.github/workflows/', 'private/'] },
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
    } satisfies ConfigFile;
    expect(validate(example)).toBe(true);
  });

  it.each([null, false, [], {}, { version: '1' }, { version: 2 }, { version: 1, extra: true }])(
    'rejects invalid root input %j',
    (input) => {
      expect(validate(input)).toBe(false);
    },
  );

  it.each(['branches', 'messages', 'files', 'tags', 'checks'])('closes the %s section', (key) => {
    expect(validate({ version: 1, [key]: { extra: true } })).toBe(false);
    expect(validate({ version: 1, [key]: null })).toBe(false);
  });

  it.each(CHECKS)('requires a boolean for checks.%s', (key) => {
    expect(validate({ version: 1, checks: { [key]: false } })).toBe(true);
    expect(validate({ version: 1, checks: { [key]: 'false' } })).toBe(false);
  });

  it.each([
    { preset: 'standard' },
    { locale: 'zh' },
    { messages: { commitMode: 'Off' } },
    { branches: { production: '  ' } },
    { branches: { integration: 42 } },
    { branches: { maxLength: 0 } },
    { branches: { maxLength: 1.5 } },
    { branches: { taskTypes: [] } },
    { branches: { taskTypes: ['fix', 'fix'] } },
    { messages: { titleMaxLength: -1 } },
    { messages: { titleMaxLength: '72' } },
    { messages: { titleMaxLength: Number.MAX_SAFE_INTEGER + 1 } },
    { messages: { types: ['feat', ' '] } },
    { messages: { types: 'feat' } },
    { files: { sensitivePaths: ['a', 'a'] } },
    { files: { sensitivePaths: [false] } },
    { tags: { prefix: '' } },
  ])('rejects invalid overrides %j', (overrides) => {
    expect(validate({ version: 1, ...overrides })).toBe(false);
  });
});
