import { JANUS_ERRORS, JanusError } from './errors.js';

/** Repository identity is scoped to the hosting service used by the adapter. */
export interface Repository {
  /** Canonical positive decimal ID, kept as text to avoid precision loss. */
  readonly id: string;
  /** Display name only. Repositories can be renamed. */
  readonly fullName: string;
}

/** A branch snapshot. The name excludes the refs/heads/ prefix. */
export interface BranchRef {
  readonly repository: Repository;
  readonly name: string;
  readonly sha: string;
}

export interface PullRequestEvent {
  readonly kind: 'pull_request';
  readonly target: BranchRef;
  readonly source: BranchRef;
  readonly number: number;
  readonly title: string;
}

/** The commit reached by resolving the tag, not the tag object's ID. */
export interface TagRef {
  readonly name: string;
  readonly commitSha: string;
  readonly annotated: boolean;
}

/** The target pins the trusted configuration even when the candidate differs. */
export type JanusEvent =
  | PullRequestEvent
  | { readonly kind: 'branch'; readonly target: BranchRef; readonly source: BranchRef }
  | { readonly kind: 'tag'; readonly target: BranchRef; readonly tag: TagRef }
  | {
      readonly kind: 'release';
      readonly target: BranchRef;
      readonly tag: TagRef;
      readonly version: string;
    };

/** A changed path. Only a confirmed binary or removal may omit text during conflict checks. */
export interface FileChange {
  readonly path: string;
  readonly previousPath?: string;
  readonly kind?: 'text' | 'binary' | 'removed';
  /** Complete candidate text, never a truncated patch. */
  readonly content?: string;
}

/** A tracked leaf in the complete candidate tree. Placeholder sizes are required in bytes. */
export interface TreeEntry {
  readonly path: string;
  readonly size?: number;
}

/** Validate repository-relative file paths without resolving or rewriting segments. */
export function isRepositoryPath(path: unknown): path is string {
  if (typeof path !== 'string' || /^[a-z]:/i.test(path) || /[\\\p{Cc}]/u.test(path)) return false;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** One authoritative result for a required check on a specific candidate commit. */
export interface ReleaseCheck {
  readonly name: string;
  readonly commitSha: string;
  readonly status: 'passed' | 'failed' | 'pending' | 'skipped' | 'cancelled' | 'warning';
}

/** Omitted collections are unknown. An empty collection means no items were found. */
export interface JanusFacts {
  readonly commits?: readonly { readonly sha: string; readonly message: string }[];
  readonly files?: readonly FileChange[];
  readonly tree?: readonly TreeEntry[];
  readonly versions?: readonly string[];
  /** Trusted requirements are collected independently of the observed check results. */
  readonly requiredChecks?: readonly string[];
  readonly checkResults?: readonly ReleaseCheck[];
}

/** Adapters supply normalized events and resolved configuration from the target. */
export interface JanusInput<Config extends object> {
  readonly config: Readonly<Config>;
  readonly event: JanusEvent;
  readonly facts?: JanusFacts;
}

/** Never treat two invalid IDs as evidence of a same-repository PR. */
export function getPullRequestOrigin(event: PullRequestEvent): 'same-repository' | 'fork' {
  const sourceId = event?.source?.repository?.id;
  const targetId = event?.target?.repository?.id;
  for (const id of [sourceId, targetId]) {
    if (typeof id !== 'string' || !/^[1-9][0-9]*$/.test(id)) {
      throw new JanusError(
        JANUS_ERRORS.invalidRepositoryId,
        'Expected a canonical positive decimal repository ID.',
      );
    }
  }
  return sourceId === targetId ? 'same-repository' : 'fork';
}
