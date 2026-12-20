import { describe, expect, it } from 'vitest';
import {
  executeRules,
  getPullRequestOrigin,
  isRuleId,
  JANUS_ERRORS,
  JanusError,
  RuleRegistry,
  type JanusInput,
  type Rule,
} from '../src/index.js';

type Config = { strict: boolean };
const target = {
  repository: { id: '1', fullName: 'example/demo' },
  name: 'develop',
  sha: 'a'.repeat(40),
};
const input: JanusInput<Config> = {
  config: { strict: true },
  event: { kind: 'branch', target, source: target },
};
const rule: Rule<Config> = {
  id: 'JANUS-BRANCH-001',
  name: 'Branch name',
  events: ['branch'],
  evaluate: () => ({ status: 'passed' }),
};
const registry = new RuleRegistry([rule]);

describe('stable error identifiers', () => {
  it('keeps published names and numbers distinct from rule IDs', () => {
    const expected = {
      invalidConfig: 'JANUS-ERR-CONFIG-001',
      invalidSelection: 'JANUS-ERR-CONFIG-002',
      duplicateSelection: 'JANUS-ERR-CONFIG-003',
      unknownRule: 'JANUS-ERR-CONFIG-004',
      invalidYaml: 'JANUS-ERR-CONFIG-005',
      configTooLarge: 'JANUS-ERR-CONFIG-006',
      invalidConfigFile: 'JANUS-ERR-CONFIG-007',
      configReadFailed: 'JANUS-ERR-CONFIG-008',
      invalidConfigInputs: 'JANUS-ERR-CONFIG-009',
      invalidBranchName: 'JANUS-ERR-CONFIG-010',
      invalidTaskType: 'JANUS-ERR-CONFIG-011',
      branchConflict: 'JANUS-ERR-CONFIG-012',
      branchLimitConflict: 'JANUS-ERR-CONFIG-013',
      invalidMessageType: 'JANUS-ERR-CONFIG-014',
      titleLimitConflict: 'JANUS-ERR-CONFIG-015',
      invalidSensitivePath: 'JANUS-ERR-CONFIG-016',
      invalidTagPrefix: 'JANUS-ERR-CONFIG-017',
      noEnabledChecks: 'JANUS-ERR-CONFIG-018',
      unsupportedConfigVersion: 'JANUS-ERR-CONFIG-019',
      invalidRepositoryId: 'JANUS-ERR-INPUT-001',
      invalidEvent: 'JANUS-ERR-INPUT-002',
      missingFacts: 'JANUS-ERR-INPUT-003',
      invalidResults: 'JANUS-ERR-INPUT-004',
      duplicateResult: 'JANUS-ERR-INPUT-005',
      githubSnapshot: 'JANUS-ERR-INPUT-006',
      invalidDefinition: 'JANUS-ERR-REGISTRY-001',
      invalidRuleId: 'JANUS-ERR-REGISTRY-002',
      duplicateRuleId: 'JANUS-ERR-REGISTRY-003',
      invalidEvents: 'JANUS-ERR-REGISTRY-004',
      invalidRequirements: 'JANUS-ERR-REGISTRY-005',
      emptyRegistry: 'JANUS-ERR-REGISTRY-006',
      invalidDecision: 'JANUS-ERR-EXECUTION-001',
      exception: 'JANUS-ERR-EXECUTION-002',
    } as const;
    expect(Object.isFrozen(JANUS_ERRORS)).toBe(true);
    for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
      expect(JANUS_ERRORS[key].code).toBe(expected[key]);
    }
    const entries = Object.values(JANUS_ERRORS);
    expect(new Set(entries.map((entry) => entry.code)).size).toBe(entries.length);
    for (const entry of entries) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(entry.code).toMatch(/^JANUS-ERR-[A-Z]+-[0-9]{3}$/);
      expect(entry.category).toBe(entry.code.split('-')[2]);
      expect(isRuleId(entry.code)).toBe(false);
    }
  });

  const cases: [keyof typeof JANUS_ERRORS, () => unknown][] = [
    [
      'invalidConfig',
      () => executeRules(registry, { ...input, config: null } as unknown as JanusInput<Config>),
    ],
    ['invalidSelection', () => executeRules(registry, input, [])],
    ['duplicateSelection', () => executeRules(registry, input, [rule.id, rule.id])],
    ['unknownRule', () => executeRules(registry, input, ['sensitive-value'])],
    [
      'invalidRepositoryId',
      () =>
        getPullRequestOrigin({
          kind: 'pull_request',
          number: 1,
          title: 'Synthetic',
          target,
          source: { ...target, repository: { id: 'sensitive-value', fullName: 'fork/demo' } },
        }),
    ],
    [
      'invalidEvent',
      () => executeRules(registry, { ...input, event: null } as unknown as JanusInput<Config>),
    ],
    ['invalidDefinition', () => new RuleRegistry(null as unknown as Rule<Config>[])],
    ['invalidDefinition', () => new RuleRegistry([null as unknown as Rule<Config>])],
    ['invalidDefinition', () => new RuleRegistry([{ ...rule, name: ' ' }])],
    [
      'invalidRuleId',
      () => new RuleRegistry([{ ...rule, id: 'sensitive-value' } as unknown as Rule<Config>]),
    ],
    ['duplicateRuleId', () => new RuleRegistry([rule, rule])],
    ['invalidEvents', () => new RuleRegistry([{ ...rule, events: [] }])],
    [
      'invalidRequirements',
      () => new RuleRegistry<Config>([{ ...rule, requires: ['files', 'files'] }]),
    ],
    ['emptyRegistry', () => executeRules(new RuleRegistry<Config>([]), input)],
  ];

  it.each(cases)('preserves TypeError behavior for %s', (key, run) => {
    expect.assertions(4);
    try {
      run();
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect(error).toBeInstanceOf(JanusError);
      expect(error).toMatchObject(JANUS_ERRORS[key]);
      expect(JSON.stringify(error) + String(error)).not.toContain('sensitive-value');
    }
  });

  it('keeps a normal policy failure separate from an engine fault even if a rule spoofs metadata', () => {
    const failure = {
      status: 'failed',
      reason: 'executor.exception',
      error: JANUS_ERRORS.exception,
    } as const;
    const rules = new RuleRegistry([{ ...rule, evaluate: () => failure }]);
    expect(executeRules(rules, input)).toEqual([
      { id: rule.id, status: 'failed', reason: 'executor.exception' },
    ]);
  });
});
