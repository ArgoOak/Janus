import { JANUS_ERRORS, JanusError, type JanusErrorInfo } from './errors.js';
import type { JanusFacts, JanusInput } from './input.js';
import { isEventKind, type RuleRegistry } from './registry.js';
import type { Rule, RuleDecision, RuleId } from './rule.js';

/** A normalized decision bound to the registered rule that produced it. */
export type RuleResult = RuleDecision & {
  readonly id: RuleId;
  /** Set only by the executor when a rule could not produce a valid decision. */
  readonly error?: JanusErrorInfo;
  readonly missingFacts?: readonly (keyof JanusFacts)[];
};

function selectRules<Config extends object>(
  registry: RuleRegistry<Config>,
  enabledIds: readonly string[] | undefined,
): readonly Rule<Config>[] {
  const rules = registry.list();
  if (!rules.length)
    throw new JanusError(JANUS_ERRORS.emptyRegistry, 'The rule registry is empty.');
  if (enabledIds === undefined) return rules;
  if (!Array.isArray(enabledIds) || !enabledIds.length) {
    throw new JanusError(
      JANUS_ERRORS.invalidSelection,
      'Expected a non-empty list of enabled rule IDs.',
    );
  }
  const selected = new Set<string>(enabledIds);
  if (selected.size !== enabledIds.length)
    throw new JanusError(JANUS_ERRORS.duplicateSelection, 'Duplicate rule ID in selection.');
  for (const id of selected) {
    if (!registry.get(id))
      throw new JanusError(JANUS_ERRORS.unknownRule, 'Unknown rule ID in selection.');
  }
  return rules.filter(({ id }) => selected.has(id));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Copy only public fields from the synchronous evaluator result. */
function normalize(value: unknown): RuleDecision | undefined {
  if (!isRecord(value)) return;
  const { status } = value;
  if (status === 'passed') return { status };
  const { reason } = value;
  if (typeof reason !== 'string' || !reason.trim()) return;
  if (status === 'skipped') return { status, reason };
  if (status !== 'failed' && status !== 'warning') return;

  const fields: Partial<Record<'actual' | 'expected' | 'suggestion', string>> = {};
  for (const key of ['actual', 'expected', 'suggestion'] as const) {
    const field = value[key];
    if (field === undefined) continue;
    if (typeof field !== 'string') return;
    fields[key] = field;
  }
  return { status, reason, ...fields };
}

function invalidDecision(id: RuleId, value: unknown): RuleResult {
  // Consume rejected promises from invalid asynchronous JavaScript callbacks.
  if (value instanceof Promise) void value.catch(() => undefined);
  return {
    id,
    status: 'failed',
    reason: 'executor.invalidDecision',
    error: JANUS_ERRORS.invalidDecision,
  };
}

function evaluateRule<Config extends object>(
  rule: Rule<Config>,
  input: JanusInput<Config>,
): RuleResult {
  const { id } = rule;
  if (!rule.events.includes(input.event.kind)) {
    return { id, status: 'skipped', reason: 'executor.eventNotApplicable' };
  }
  try {
    if (rule.isEnabled) {
      const enabled: unknown = rule.isEnabled(input.config);
      if (enabled === false) return { id, status: 'skipped', reason: 'executor.disabled' };
      if (enabled !== true) return invalidDecision(id, enabled);
    }
    const missingFacts = rule.requires?.filter((key) => !Array.isArray(input.facts?.[key]));
    if (missingFacts?.length) {
      return {
        id,
        status: 'failed',
        reason: 'executor.missingFacts',
        error: JANUS_ERRORS.missingFacts,
        missingFacts,
      };
    }
    const value: unknown = rule.evaluate(input);
    const decision = value instanceof Promise ? undefined : normalize(value);
    return decision ? { id, ...decision } : invalidDecision(id, value);
  } catch {
    // Thrown values may include credentials or raw event data.
    return { id, status: 'failed', reason: 'executor.exception', error: JANUS_ERRORS.exception };
  }
}

/** Validate the full selection before evaluating any rules, in registration order. */
export function executeRules<Config extends object>(
  registry: RuleRegistry<Config>,
  input: JanusInput<Config>,
  enabledIds?: readonly string[],
): readonly RuleResult[] {
  if (!isRecord(input?.config)) {
    throw new JanusError(JANUS_ERRORS.invalidConfig, 'Expected a resolved configuration object.');
  }
  if (!isEventKind(input.event?.kind)) {
    throw new JanusError(JANUS_ERRORS.invalidEvent, 'Expected a supported event.');
  }
  const rules = selectRules(registry, enabledIds);
  return rules.map((rule) => evaluateRule(rule, input));
}
