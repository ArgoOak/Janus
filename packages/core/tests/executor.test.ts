import { describe, expect, it, vi } from 'vitest';
import {
  executeRules,
  RuleRegistry,
  type JanusInput,
  type Rule,
  type RuleDecision,
} from '../src/index.js';

type Config = { strict: boolean };
const target = {
  repository: { id: '10', fullName: 'example/project' },
  name: 'develop',
  sha: 'a'.repeat(40),
};
const input: JanusInput<Config> = {
  config: { strict: true },
  event: {
    kind: 'pull_request',
    target,
    source: { ...target, name: 'fix/issue', sha: 'b'.repeat(40) },
    number: 1,
    title: 'fix: correct input',
  },
};
const first: Rule<Config> = {
  id: 'JANUS-PR-001',
  name: 'Title',
  events: ['pull_request'],
  evaluate: () => ({ status: 'passed' }),
};
const second: Rule<Config> = { ...first, id: 'JANUS-PR-002', name: 'Description' };
const third: Rule<Config> = { ...first, id: 'JANUS-REPO-001', name: 'Files', requires: ['files'] };

describe('execution plan', () => {
  it('selects a subset in registry order and passes through the normalized input', () => {
    const order: string[] = [];
    const rules = [first, second, third].map((rule) => ({
      ...rule,
      evaluate: (received: JanusInput<Config>) => {
        order.push(rule.id);
        expect(received).toBe(input);
        return rule.evaluate(received);
      },
    }));
    const registry = new RuleRegistry(rules);
    const results = executeRules(registry, input, [second.id, first.id]);
    expect(order).toEqual([first.id, second.id]);
    expect(results).toEqual([
      { id: first.id, status: 'passed' },
      { id: second.id, status: 'passed' },
    ]);
  });

  it.each([
    { ids: [first.id, 'JANUS-PR-999'] },
    { ids: [first.id, first.id] },
    { ids: [] },
    { ids: null },
    { ids: first.id },
  ])('rejects invalid selection $ids before running any rule', ({ ids }) => {
    const evaluate = vi.fn(first.evaluate);
    const registry = new RuleRegistry([{ ...first, evaluate }]);
    expect(() => executeRules(registry, input, ids as readonly string[])).toThrow(TypeError);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('rejects an empty registry', () => {
    expect(() => executeRules(new RuleRegistry<Config>([]), input)).toThrow(TypeError);
  });

  it.each([{ config: null }, { config: [] }, { event: null }, { event: { kind: 'unknown' } }])(
    'rejects invalid execution input %j',
    (invalid) => {
      const malformed = { ...input, ...invalid } as unknown as JanusInput<Config>;
      expect(() => executeRules(new RuleRegistry([first]), malformed)).toThrow(TypeError);
    },
  );
});

describe('event and fact checks', () => {
  it('checks the event and trusted configuration before requiring data or evaluating', () => {
    const isEnabled = vi.fn((config: Config) => config.strict);
    const evaluate = vi.fn(third.evaluate);
    const registry = new RuleRegistry<Config>([{ ...third, isEnabled, evaluate }]);
    expect(isEnabled).not.toHaveBeenCalled();
    const branch = {
      kind: 'branch',
      source: input.event.target,
      target: input.event.target,
    } as const;
    expect(executeRules(registry, { ...input, event: branch })[0]).toMatchObject({
      reason: 'executor.eventNotApplicable',
    });
    expect(isEnabled).not.toHaveBeenCalled();
    const disabled = { strict: false };
    expect(executeRules(registry, { ...input, config: disabled })).toEqual([
      { id: third.id, status: 'skipped', reason: 'executor.disabled' },
    ]);
    expect(isEnabled).toHaveBeenCalledWith(disabled);
    expect(executeRules(registry, input)[0]).toMatchObject({ reason: 'executor.missingFacts' });
    expect(evaluate).not.toHaveBeenCalled();
    expect(executeRules(registry, { ...input, facts: { files: [] } })[0]?.status).toBe('passed');
    expect(evaluate).toHaveBeenCalledOnce();
  });

  it('blocks invalid or throwing enablement checks and continues with other rules', () => {
    const registry = new RuleRegistry<Config>([
      { ...first, isEnabled: () => 'false' as unknown as boolean },
      {
        ...second,
        isEnabled: () => {
          throw new Error('private');
        },
      },
      { ...third, isEnabled: () => Promise.reject(new Error('async')) as unknown as boolean },
      { ...first, id: 'JANUS-PR-003' },
    ]);
    expect(executeRules(registry, input)).toMatchObject([
      { status: 'failed', reason: 'executor.invalidDecision' },
      { status: 'failed', reason: 'executor.exception' },
      { status: 'failed', reason: 'executor.invalidDecision' },
      { status: 'passed' },
    ]);
  });
  it('skips non-applicable rules before reading their required facts', () => {
    const evaluate = vi.fn(third.evaluate);
    const registry = new RuleRegistry<Config>([{ ...third, events: ['release'], evaluate }]);
    expect(executeRules(registry, input)).toEqual([
      { id: third.id, status: 'skipped', reason: 'executor.eventNotApplicable' },
    ]);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('lists all missing facts, accepts empty arrays, and checks each run independently', () => {
    const evaluate = vi.fn(third.evaluate);
    const registry = new RuleRegistry<Config>([
      { ...third, requires: ['commits', 'versions', 'files'], evaluate },
    ]);
    expect(executeRules(registry, { ...input, facts: { versions: [] } })).toEqual([
      {
        id: third.id,
        status: 'failed',
        reason: 'executor.missingFacts',
        error: { category: 'INPUT', code: 'JANUS-ERR-INPUT-003' },
        missingFacts: ['commits', 'files'],
      },
    ]);
    expect(evaluate).not.toHaveBeenCalled();
    const complete = { ...input, facts: { commits: [], files: [], versions: [] } };
    expect(executeRules(registry, complete)).toEqual([{ id: third.id, status: 'passed' }]);
    expect(evaluate).toHaveBeenCalledExactlyOnceWith(complete);
  });

  it('blocks missing or malformed collections without blocking unrelated rules', () => {
    const registry = new RuleRegistry([third, first]);
    for (const facts of [{}, { files: null }, { files: 'file' }]) {
      expect(executeRules(registry, { ...input, facts } as JanusInput<Config>)).toEqual([
        {
          id: third.id,
          status: 'failed',
          reason: 'executor.missingFacts',
          error: { category: 'INPUT', code: 'JANUS-ERR-INPUT-003' },
          missingFacts: ['files'],
        },
        { id: first.id, status: 'passed' },
      ]);
    }
  });
});

describe('rule decisions', () => {
  it('keeps diagnostic fields and continues after failures and exceptions without exposing thrown data', () => {
    const failure = {
      status: 'failed',
      reason: 'title.invalid',
      actual: 'a',
      expected: 'b',
      suggestion: 'title.fix',
    } as const;
    const registry = new RuleRegistry<Config>([
      { ...first, evaluate: () => failure },
      {
        ...second,
        evaluate: () => {
          throw new Error('sensitive test value');
        },
      },
      { ...third, requires: [], evaluate: () => ({ status: 'warning', reason: 'files.large' }) },
    ]);
    expect(executeRules(registry, input)).toEqual([
      { id: first.id, ...failure },
      {
        id: second.id,
        status: 'failed',
        reason: 'executor.exception',
        error: { category: 'EXECUTION', code: 'JANUS-ERR-EXECUTION-002' },
      },
      { id: third.id, status: 'warning', reason: 'files.large' },
    ]);
  });

  it('preserves an explicit skip reason and discards untrusted extra fields', () => {
    const registry = new RuleRegistry<Config>([
      {
        ...first,
        evaluate: () => ({ status: 'skipped', reason: 'title.notApplicable', id: second.id }),
      },
      { ...second, evaluate: () => ({ status: 'passed', id: first.id, payload: input }) },
    ]);
    expect(executeRules(registry, input)).toEqual([
      { id: first.id, status: 'skipped', reason: 'title.notApplicable' },
      { id: second.id, status: 'passed' },
    ]);
  });

  it.each([
    null,
    undefined,
    [],
    { status: 'unknown', reason: 'other' },
    { status: 'skipped', reason: ' ' },
    { status: 'warning' },
    { status: 'failed', reason: 'invalid', suggestion: 1 },
  ])('converts invalid output %j into a failure', (value) => {
    const registry = new RuleRegistry([
      { ...first, evaluate: () => value as unknown as RuleDecision },
    ]);
    expect(executeRules(registry, input)).toEqual([
      {
        id: first.id,
        status: 'failed',
        reason: 'executor.invalidDecision',
        error: { category: 'EXECUTION', code: 'JANUS-ERR-EXECUTION-001' },
      },
    ]);
  });

  it('rejects asynchronous decisions from JavaScript rules without leaking rejections', () => {
    const evaluate = () =>
      Promise.reject(new Error('invalid async rule')) as unknown as RuleDecision;
    const registry = new RuleRegistry([{ ...first, evaluate }, second]);
    expect(executeRules(registry, input)).toEqual([
      {
        id: first.id,
        status: 'failed',
        reason: 'executor.invalidDecision',
        error: { category: 'EXECUTION', code: 'JANUS-ERR-EXECUTION-001' },
      },
      { id: second.id, status: 'passed' },
    ]);
  });
});
