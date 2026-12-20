/** Configuration format version, independent of the Janus package version. */
export const CONFIG_VERSION = 1;
export const PRESETS = Object.freeze(['Minimal', 'Standard', 'Strict'] as const);
export const COMMIT_MODES = Object.freeze(['Relaxed', 'Strict'] as const);
export const LOCALES = Object.freeze(['en', 'zh-CN'] as const);

/** Policy groups in A01–A08 order. A group may contain several registered rules. */
export const CHECKS = Object.freeze([
  'branchName',
  'pullRequestSource',
  'pullRequestTitle',
  'commitMessage',
  'version',
  'tag',
  'files',
  'release',
] as const);

export type Preset = (typeof PRESETS)[number];
export type CommitMode = (typeof COMMIT_MODES)[number];
export type Locale = (typeof LOCALES)[number];
export type CheckName = (typeof CHECKS)[number];

interface PolicySections {
  readonly branches: {
    readonly production: string;
    readonly integration: string;
    readonly taskTypes: readonly string[];
    readonly maxLength: number;
  };
  readonly messages: {
    readonly types: readonly string[];
    readonly titleMaxLength: number;
    readonly commitMode: CommitMode;
  };
  readonly files: {
    readonly sensitivePaths: readonly string[];
  };
  readonly tags: {
    readonly prefix: string;
  };
  readonly checks: Readonly<Record<CheckName, boolean>>;
}

/** A validated target file. Absence of the file is separate from a missing version. */
export type ConfigFile = {
  readonly version: typeof CONFIG_VERSION;
  readonly preset?: Preset;
  readonly locale?: Locale;
} & {
  readonly [Section in keyof PolicySections]?: Partial<PolicySections[Section]>;
};

/** Only presentation options can be supplied separately by the caller. */
export interface AuthorizedInputs {
  readonly locale?: Locale;
}

/** Complete policy after resolving trusted settings. Rules never consume partial files. */
export interface ResolvedConfig extends PolicySections {
  readonly version: typeof CONFIG_VERSION;
  readonly preset: Preset;
  readonly locale: Locale;
}

export { loadTargetConfig, parseConfigYaml, type ConfigReader } from './loader.js';
