/** The version reported by Janus integrations. */
export const JANUS_VERSION = '0.0.0';

export {
  getPullRequestOrigin,
  isRepositoryPath,
  type FileChange,
  type TreeEntry,
  type ReleaseCheck,
  type BranchRef,
  type JanusEvent,
  type JanusFacts,
  type JanusInput,
  type PullRequestEvent,
  type Repository,
  type TagRef,
} from './input.js';

export { isRuleId, type Rule, type RuleCategory, type RuleDecision, type RuleId } from './rule.js';
export { RuleRegistry } from './registry.js';
export { executeRules, type RuleResult } from './executor.js';
export {
  JANUS_ERRORS,
  JanusError,
  type JanusErrorInfo,
  type JanusErrorCode,
  type JanusErrorCategory,
} from './errors.js';
export { aggregateResults, type ResultSummary } from './aggregate.js';
