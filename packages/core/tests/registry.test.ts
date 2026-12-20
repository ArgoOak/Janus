import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { isRuleId, RuleRegistry, type Rule, type RuleDecision, type RuleId } from '../src/index.js';

type Config = { strict: boolean };

const branch: Rule<Config> = {
  id: 'JANUS-BRANCH-002',
  name: 'Branch source',
  events: ['branch', 'pull_request'],
  evaluate: () => ({ status: 'passed' }),
};
const title: Rule<Config> = {
  id: 'JANUS-PR-001',
  name: 'Title',
  events: ['pull_request'],
  requires: ['commits'],
  evaluate: ({ config }) => ({
    status: config.strict ? 'failed' : 'warning',
    reason: 'title.invalid',
  }),
};

describe('rule identifiers', () => {
  it('accepts the documented categories with three ASCII digits', () => {
    for (const category of [
      'BRANCH',
      'PR',
      'COMMIT',
      'VERSION',
      'TAG',
      'REPO',
      'RELEASE',
      'CONFIG',
      'SYSTEM',
    ]) {
      expect(isRuleId(`JANUS-${category}-123`)).toBe(true);
    }
    expectTypeOf<'JANUS-TAG-012'>().toMatchTypeOf<RuleId>();
    expectTypeOf<'JANUS-TAG-12'>().not.toMatchTypeOf<RuleId>();
    expectTypeOf<{ status: 'skipped' }>().not.toMatchTypeOf<RuleDecision>();
  });

  it.each([
    null,
    12,
    'JANUS-pr-001',
    'JANUS-PR-1',
    'JANUS-PR-0001',
    'JANUS-OTHER-001',
    'JANUS-PR-001 ',
  ])('rejects %j without coercion', (id) => {
    expect(isRuleId(id)).toBe(false);
  });
});

describe('RuleRegistry', () => {
  it('looks up rules and selects event scopes in registration order without evaluation', () => {
    const evaluate = vi.fn(title.evaluate);
    const registry = new RuleRegistry([{ ...title, evaluate }, branch]);
    expect(registry.list().map((rule) => rule.id)).toEqual([title.id, branch.id]);
    expect(registry.list('pull_request')).toEqual(registry.list());
    expect(registry.list('branch')).toEqual([registry.get(branch.id)]);
    expect(registry.list('release')).toEqual([]);
    expect(registry.get('JANUS-TAG-001')).toBeUndefined();
    expect(registry.get(title.id)?.requires).toEqual(['commits']);
    expect(evaluate).not.toHaveBeenCalled();
    expect(new RuleRegistry<Config>([]).list()).toEqual([]);
  });

  it('rejects duplicate IDs even when the rules apply to disjoint events', () => {
    expect(() => new RuleRegistry([branch, { ...title, id: branch.id, events: ['tag'] }])).toThrow(
      /Duplicate rule ID JANUS-BRANCH-002/,
    );
  });

  it('takes immutable snapshots without freezing the caller’s definitions', () => {
    const events: ('tag' | 'release')[] = ['tag'];
    const requires: ('versions' | 'files')[] = ['versions'];
    const original = { ...branch, events, requires };
    const registry = new RuleRegistry([original]);
    original.name = 'Updated';
    events.push('release');
    requires.push('files');
    const stored = registry.get(branch.id);
    expect(stored?.name).toBe(branch.name);
    expect(stored?.events).toEqual(['tag']);
    expect(stored?.requires).toEqual(['versions']);
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored?.events)).toBe(true);
    expect(Object.isFrozen(stored?.requires)).toBe(true);
    expect(registry.list('release')).toEqual([]);
  });

  it.each([
    { id: 'JANUS-PR-1' },
    { name: '  ' },
    { evaluate: undefined },
    { isEnabled: false },
    { events: [] },
    { events: ['branch', 'branch'] },
    { events: ['unknown'] },
    { events: 'tag' },
    { requires: ['files', 'files'] },
    { requires: ['missing'] },
    { requires: null },
  ])('rejects malformed JavaScript definitions %j', (invalid) => {
    const rule = { ...branch, ...invalid } as unknown as Rule<Config>;
    expect(() => new RuleRegistry([rule])).toThrow(TypeError);
  });
});
