import { JANUS_ERRORS, JanusError } from '@janus/core';
import {
  CONFIG_VERSION,
  LOCALES,
  type AuthorizedInputs,
  type ConfigFile,
  type Locale,
  type Preset,
  type ResolvedConfig,
} from './model.js';
import { validateConfigFile } from './loader.js';
import { validatePolicy } from './validate.js';

const defaults: ResolvedConfig = {
  version: CONFIG_VERSION,
  preset: 'Standard',
  locale: 'en',
  branches: {
    production: 'master',
    integration: 'develop',
    taskTypes: ['feature', 'fix', 'refactor', 'docs', 'test', 'perf', 'build', 'ci', 'chore'],
    maxLength: 100,
  },
  messages: {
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
    titleMaxLength: 100,
    commitMode: 'Relaxed',
  },
  files: { sensitivePaths: [] },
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

// New check groups require an explicit decision for the minimal policy.
const profiles: Record<Preset, Pick<ResolvedConfig, 'checks' | 'messages'>> = {
  Minimal: {
    messages: defaults.messages,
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
  Standard: { checks: defaults.checks, messages: defaults.messages },
  Strict: { checks: defaults.checks, messages: { ...defaults.messages, commitMode: 'Strict' } },
};

// JSON Schema cannot distinguish an absent optional field from an own undefined value.
// Inspect descriptors before validation so inherited settings and getters are never applied.
function isDataRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).every((key) => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return typeof key === 'string' && field?.enumerable && field.value !== undefined;
  });
}

function checkedFile(value: unknown): ConfigFile {
  if (
    !isDataRecord(value) ||
    Object.values(value).some((section) => typeof section === 'object' && !isDataRecord(section))
  ) {
    throw new JanusError(JANUS_ERRORS.invalidConfigFile, 'Expected plain configuration data.');
  }
  return validateConfigFile(value);
}

function callerLocale(inputs: unknown): Locale | undefined {
  if (isDataRecord(inputs)) {
    const keys = Object.keys(inputs);
    if (keys.length === 0) return undefined;
    if (keys.length === 1 && keys[0] === 'locale') {
      const locale = LOCALES.find((item) => item === inputs.locale);
      if (locale) return locale;
    }
  }
  throw new JanusError(JANUS_ERRORS.invalidConfigInputs, 'Invalid configuration inputs.');
}

/** Resolve a validated target file or confirmed absence. Never spread caller inputs into policy. */
export function resolveConfig(
  targetFile: ConfigFile | undefined,
  inputs: AuthorizedInputs = {},
): ResolvedConfig {
  const file: ConfigFile =
    targetFile === undefined ? { version: CONFIG_VERSION } : checkedFile(targetFile);
  const preset = file.preset ?? defaults.preset;
  const profile = profiles[preset];
  const branches = { ...defaults.branches, ...file.branches };
  const messages = { ...profile.messages, ...file.messages };
  const sensitivePaths = file.files?.sensitivePaths ?? defaults.files.sensitivePaths;

  const resolved: ResolvedConfig = Object.freeze({
    version: CONFIG_VERSION,
    preset,
    locale: callerLocale(inputs) ?? file.locale ?? defaults.locale,
    branches: Object.freeze({ ...branches, taskTypes: Object.freeze([...branches.taskTypes]) }),
    messages: Object.freeze({ ...messages, types: Object.freeze([...messages.types]) }),
    files: Object.freeze({ sensitivePaths: Object.freeze([...sensitivePaths]) }),
    tags: Object.freeze({ ...defaults.tags, ...file.tags }),
    checks: Object.freeze({ ...profile.checks, ...file.checks }),
  });
  validatePolicy(resolved);
  return resolved;
}
