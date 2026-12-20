import type { JanusEvent, JanusFacts, JanusInput } from './input.js';

const categories = [
  'BRANCH',
  'PR',
  'COMMIT',
  'VERSION',
  'TAG',
  'REPO',
  'RELEASE',
  'CONFIG',
  'SYSTEM',
] as const;

export type RuleCategory = (typeof categories)[number];
type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type RuleId = `JANUS-${RuleCategory}-${Digit}${Digit}${Digit}`;

/** A rule supplies a reason key and optional diagnostic data. The registry owns its ID. */
export type RuleDecision =
  | { readonly status: 'passed' }
  | { readonly status: 'skipped'; readonly reason: string }
  | {
      readonly status: 'failed' | 'warning';
      readonly reason: string;
      readonly actual?: string;
      readonly expected?: string;
      readonly suggestion?: string;
    };

export interface Rule<Config extends object> {
  readonly id: RuleId;
  readonly name: string;
  readonly events: readonly JanusEvent['kind'][];
  /** A disabled rule needs no facts. This check only receives trusted configuration. */
  readonly isEnabled?: (config: Readonly<Config>) => boolean;
  readonly requires?: readonly (keyof JanusFacts)[];
  readonly evaluate: (input: JanusInput<Config>) => RuleDecision;
}

const idPattern = new RegExp(`^JANUS-(${categories.join('|')})-[0-9]{3}$`);

/** Check untyped identifiers before looking up a rule from configuration. */
export function isRuleId(value: unknown): value is RuleId {
  return typeof value === 'string' && idPattern.test(value);
}
