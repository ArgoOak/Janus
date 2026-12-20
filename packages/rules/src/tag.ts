import type { ResolvedConfig } from '@janus/config';
import type { Rule } from '@janus/core';

import { readCandidate } from './version.js';

export function isCommitSha(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value) &&
    !/^0+$/.test(value)
  );
}

/** Compare the peeled commit with an independently pinned target, never the tag object ID. */
export const tagRule: Rule<ResolvedConfig> = {
  id: 'JANUS-TAG-001',
  name: 'Annotated tag source and commit',
  events: ['tag', 'release'],
  isEnabled: (config) => config.checks.tag,
  evaluate({ event, config }) {
    if (event.kind !== 'tag' && event.kind !== 'release')
      return { status: 'skipped', reason: 'executor.eventNotApplicable' };
    const candidate = readCandidate(event, config.tags.prefix);
    if (typeof candidate === 'string') return { status: 'failed', reason: candidate };
    if (event.tag.annotated !== true) return { status: 'failed', reason: 'tag.annotation' };

    const { target, tag } = event;
    if (candidate.stage === 'stable') {
      if (target?.name !== config.branches.production)
        return { status: 'failed', reason: 'tag.production' };
    } else if (target?.name !== `release/${candidate.line}.${candidate.patch}`) {
      return { status: 'failed', reason: 'tag.prerelease' };
    }

    if (!isCommitSha(target.sha) || !isCommitSha(tag.commitSha))
      return { status: 'failed', reason: 'tag.invalidSha' };
    if (target.sha.toLowerCase() !== tag.commitSha.toLowerCase())
      return { status: 'failed', reason: 'tag.commit' };
    return { status: 'passed' };
  },
};
