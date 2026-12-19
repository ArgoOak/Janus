import type { JanusEvent, JanusFacts } from './input.js';
import { isRuleId, type Rule } from './rule.js';

const events: ReadonlySet<JanusEvent['kind']> = new Set([
  'pull_request',
  'branch',
  'tag',
  'release',
]);
const facts: ReadonlySet<keyof JanusFacts> = new Set(['files', 'commits', 'versions']);

/** Shared runtime check for normalized event kinds. */
export function isEventKind(kind: JanusEvent['kind']): boolean {
  return events.has(kind);
}

function snapshotKeys<Key extends string>(
  keys: readonly Key[],
  allowed: ReadonlySet<Key>,
  field: string,
): readonly Key[] {
  if (!Array.isArray(keys)) throw new TypeError(`Expected a list of ${field}.`);
  const copy = Array.from<Key>(keys);
  if (new Set(copy).size !== copy.length || copy.some((key) => !allowed.has(key))) {
    throw new TypeError(`Unknown or duplicate entry in ${field}.`);
  }
  return Object.freeze(copy);
}

/** A fixed, ordered collection of rules. Registration never evaluates candidate input. */
export class RuleRegistry<Config extends object> {
  readonly #byId = new Map<string, Rule<Config>>();

  constructor(rules: readonly Rule<Config>[]) {
    for (const { id, name, events: scope, requires = [], evaluate } of rules) {
      if (!isRuleId(id)) throw new TypeError('Invalid Janus rule ID.');
      if (this.#byId.has(id)) throw new TypeError(`Duplicate rule ID ${id}.`);
      if (typeof name !== 'string' || !name.trim()) throw new TypeError(`Missing name for ${id}.`);
      if (typeof evaluate !== 'function') throw new TypeError(`Missing evaluator for ${id}.`);

      const eventKinds = snapshotKeys(scope, events, `${id} events`);
      if (!eventKinds.length) throw new TypeError(`Missing event scope for ${id}.`);
      this.#byId.set(
        id,
        Object.freeze({
          id,
          name,
          events: eventKinds,
          requires: snapshotKeys(requires, facts, `${id} requirements`),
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
