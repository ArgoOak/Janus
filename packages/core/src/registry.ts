import { JANUS_ERRORS, JanusError } from './errors.js';
import type { JanusEvent, JanusFacts } from './input.js';
import { isRuleId, type Rule } from './rule.js';

const events: ReadonlySet<JanusEvent['kind']> = new Set([
  'pull_request',
  'branch',
  'tag',
  'release',
]);
const facts: ReadonlySet<keyof JanusFacts> = new Set([
  'files',
  'commits',
  'tree',
  'versions',
  'requiredChecks',
  'checkResults',
]);

/** Shared runtime check for normalized event kinds. */
export function isEventKind(kind: JanusEvent['kind']): boolean {
  return events.has(kind);
}

function snapshotKeys<Key extends string>(
  keys: readonly Key[],
  allowed: ReadonlySet<Key>,
  field: 'events' | 'requirements',
  id: string,
): readonly Key[] {
  const info = field === 'events' ? JANUS_ERRORS.invalidEvents : JANUS_ERRORS.invalidRequirements;
  if (!Array.isArray(keys)) throw new JanusError(info, `Expected a list of ${field} for ${id}.`);
  const copy = Array.from<Key>(keys);
  if (new Set(copy).size !== copy.length || copy.some((key) => !allowed.has(key))) {
    throw new JanusError(info, `Unknown or duplicate entry in ${field} for ${id}.`);
  }
  return Object.freeze(copy);
}

/** A fixed, ordered collection of rules. Registration never evaluates candidate input. */
export class RuleRegistry<Config extends object> {
  readonly #byId = new Map<string, Rule<Config>>();

  constructor(rules: readonly Rule<Config>[]) {
    if (!Array.isArray(rules))
      throw new JanusError(JANUS_ERRORS.invalidDefinition, 'Expected a list of rules.');
    for (const rule of rules as readonly Rule<Config>[]) {
      if (!rule || typeof rule !== 'object')
        throw new JanusError(JANUS_ERRORS.invalidDefinition, 'Expected a rule definition.');
      const { id, name, events: scope, requires = [], isEnabled, evaluate } = rule;
      if (!isRuleId(id)) throw new JanusError(JANUS_ERRORS.invalidRuleId, 'Invalid Janus rule ID.');
      if (this.#byId.has(id))
        throw new JanusError(JANUS_ERRORS.duplicateRuleId, `Duplicate rule ID ${id}.`);
      if (typeof name !== 'string' || !name.trim())
        throw new JanusError(JANUS_ERRORS.invalidDefinition, `Missing name for ${id}.`);
      if (isEnabled !== undefined && typeof isEnabled !== 'function')
        throw new JanusError(JANUS_ERRORS.invalidDefinition, `Invalid enablement check for ${id}.`);
      if (typeof evaluate !== 'function')
        throw new JanusError(JANUS_ERRORS.invalidDefinition, `Missing evaluator for ${id}.`);

      const eventKinds = snapshotKeys(scope, events, 'events', id);
      if (!eventKinds.length)
        throw new JanusError(JANUS_ERRORS.invalidEvents, `Missing event scope for ${id}.`);
      this.#byId.set(
        id,
        Object.freeze({
          id,
          name,
          events: eventKinds,
          requires: snapshotKeys(requires, facts, 'requirements', id),
          ...(isEnabled && { isEnabled }),
          evaluate,
        }),
      );
    }
  }

  /** Unknown IDs remain distinguishable from registered but inapplicable rules. */
  get(id: string): Rule<Config> | undefined {
    return this.#byId.get(id);
  }

  /** Return a detached list in registration order, optionally limited to one event. */
  list(kind?: JanusEvent['kind']): readonly Rule<Config>[] {
    const rules = [...this.#byId.values()];
    return kind === undefined ? rules : rules.filter((rule) => rule.events.includes(kind));
  }
}
