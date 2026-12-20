import type { ResolvedConfig } from '@janus/config';
import type { Rule } from '@janus/core';
import { headerProblem } from './message-header.js';

/** A04 emits one decision for all commit headers in a pull request. */
export const commitMessageRule: Rule<ResolvedConfig> = {
  id: 'JANUS-COMMIT-001',
  name: 'Commit messages',
  events: ['pull_request'],
  isEnabled: (config) => config.checks.commitMessage,
  requires: ['commits'],
  evaluate({ config, facts }) {
    const commits = facts?.commits;
    if (!commits) return { status: 'failed', reason: 'commitMessage.invalidData' };
    let violations = 0;
    for (const commit of commits) {
      if (typeof commit?.message !== 'string') {
        return { status: 'failed', reason: 'commitMessage.invalidData' };
      }
      // Ignore the body and trailers but never skip a blank first line.
      const [subject] = commit.message.split(/\r?\n/, 1);
      if (headerProblem(subject, config.messages.types)) violations++;
    }
    if (violations === 0) return { status: 'passed' };
    return {
      status: config.messages.commitMode === 'Relaxed' ? 'warning' : 'failed',
      reason: 'commitMessage.invalid',
      actual: String(violations),
      expected: '0',
    };
  },
};
