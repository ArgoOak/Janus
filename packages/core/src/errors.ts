function define<Category extends string, Serial extends string>(
  category: Category,
  serial: Serial,
) {
  return Object.freeze({ category, code: `JANUS-ERR-${category}-${serial}` as const });
}

/** Append new codes only. Never renumber or reuse an existing entry. */
export const JANUS_ERRORS = Object.freeze({
  invalidConfig: define('CONFIG', '001'),
  invalidSelection: define('CONFIG', '002'),
  duplicateSelection: define('CONFIG', '003'),
  unknownRule: define('CONFIG', '004'),
  invalidYaml: define('CONFIG', '005'),
  configTooLarge: define('CONFIG', '006'),
  invalidConfigFile: define('CONFIG', '007'),
  configReadFailed: define('CONFIG', '008'),
  invalidConfigInputs: define('CONFIG', '009'),
  invalidBranchName: define('CONFIG', '010'),
  invalidTaskType: define('CONFIG', '011'),
  branchConflict: define('CONFIG', '012'),
  branchLimitConflict: define('CONFIG', '013'),
  invalidMessageType: define('CONFIG', '014'),
  titleLimitConflict: define('CONFIG', '015'),
  invalidSensitivePath: define('CONFIG', '016'),
  invalidTagPrefix: define('CONFIG', '017'),
  noEnabledChecks: define('CONFIG', '018'),
  unsupportedConfigVersion: define('CONFIG', '019'),
  invalidRepositoryId: define('INPUT', '001'),
  invalidEvent: define('INPUT', '002'),
  missingFacts: define('INPUT', '003'),
  invalidResults: define('INPUT', '004'),
  duplicateResult: define('INPUT', '005'),
  githubSnapshot: define('INPUT', '006'),
  invalidDefinition: define('REGISTRY', '001'),
  invalidRuleId: define('REGISTRY', '002'),
  duplicateRuleId: define('REGISTRY', '003'),
  invalidEvents: define('REGISTRY', '004'),
  invalidRequirements: define('REGISTRY', '005'),
  emptyRegistry: define('REGISTRY', '006'),
  invalidDecision: define('EXECUTION', '001'),
  exception: define('EXECUTION', '002'),
});

export type JanusErrorInfo = (typeof JANUS_ERRORS)[keyof typeof JANUS_ERRORS];
export type JanusErrorCode = JanusErrorInfo['code'];
export type JanusErrorCategory = JanusErrorInfo['category'];

/** A validation failure raised before evaluation. Consumers should match the code. */
export class JanusError extends TypeError {
  readonly code: JanusErrorCode;
  readonly category: JanusErrorCategory;

  constructor(info: JanusErrorInfo, message: string) {
    super(message);
    this.name = 'JanusError';
    this.code = info.code;
    this.category = info.category;
  }
}
