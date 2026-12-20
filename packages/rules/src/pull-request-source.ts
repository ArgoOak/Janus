import type { ResolvedConfig } from '@janus/config';
import { getPullRequestOrigin, JANUS_ERRORS, JanusError, type Rule } from '@janus/core';
import { classifyBranch } from './branch-name.js';

/** A02 checks the target and repository identity even when A01 is disabled. */
export const pullRequestSourceRule: Rule<ResolvedConfig> = {
  id: 'JANUS-BRANCH-002',
  name: 'Pull request source and target',
  events: ['pull_request'],
  evaluate({ event, config }) {
    if (event.kind !== 'pull_request') {
      return { status: 'skipped', reason: 'executor.eventNotApplicable' };
    }
    if (!config.checks.pullRequestSource) {
      return { status: 'skipped', reason: 'pullRequestSource.disabled' };
    }

    let origin;
    try {
      origin = getPullRequestOrigin(event);
    } catch (error) {
      if (error instanceof JanusError && error.code === JANUS_ERRORS.invalidRepositoryId.code) {
        return { status: 'failed', reason: 'pullRequestSource.identity' };
      }
      throw error;
    }

    const { branches } = config;
    const target = event.target.name;
    if (target !== branches.production && target !== branches.integration) {
      return { status: 'failed', reason: 'pullRequestSource.target' };
    }
    const name = event.source.name;
    const source = typeof name === 'string' ? classifyBranch(name, branches) : undefined;
    if (source === 'task' && target === branches.integration) return { status: 'passed' };
    if (origin === 'fork') return { status: 'failed', reason: 'pullRequestSource.fork' };

    // Both long-lived targets accept upstream release and hotfix branches.
    if (source === 'release' || source === 'hotfix') return { status: 'passed' };
    if (target === branches.production) {
      return { status: 'failed', reason: 'pullRequestSource.production' };
    }
    if (source === 'production') return { status: 'passed' };
    return { status: 'failed', reason: 'pullRequestSource.integration' };
  },
};
