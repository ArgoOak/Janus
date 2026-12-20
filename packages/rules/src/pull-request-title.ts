import type { ResolvedConfig } from '@janus/config';
import type { Rule } from '@janus/core';
import { headerProblem } from './message-header.js';

/** A03 checks one complete PR title, independently of commit message mode. */
export const pullRequestTitleRule: Rule<ResolvedConfig> = {
  id: 'JANUS-PR-001',
  name: 'Pull request title and length',
  events: ['pull_request'],
  evaluate({ event, config }) {
    if (event.kind !== 'pull_request') {
      return { status: 'skipped', reason: 'executor.eventNotApplicable' };
    }
    if (!config.checks.pullRequestTitle) {
      return { status: 'skipped', reason: 'pullRequestTitle.disabled' };
    }

    const { types, titleMaxLength } = config.messages;
    const problem = headerProblem(event.title, types, titleMaxLength);
    if (problem) return { status: 'failed', reason: `pullRequestTitle.${problem}` };
    return { status: 'passed' };
  },
};
