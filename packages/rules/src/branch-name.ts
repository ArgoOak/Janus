import type { ResolvedConfig } from '@janus/config';
import type { Rule } from '@janus/core';

import { parseVersion } from './version.js';

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Preserve branch categories for source policy, independently of the A01 length limit. */
export function classifyBranch(name: string, branches: ResolvedConfig['branches']) {
  if (name === branches.production) return 'production';
  if (name === branches.integration) return 'integration';
  const separator = name.indexOf('/');
  if (separator < 1) return undefined;
  const type = name.slice(0, separator);
  const suffix = name.slice(separator + 1);
  if (type === 'release' || type === 'hotfix')
    return parseVersion(suffix)?.stage === 'stable' ? type : undefined;
  if (!slug.test(suffix)) return undefined;
  if (type === 'spike') return 'spike';
  return branches.taskTypes.includes(type) ? 'task' : undefined;
}

/** A01 checks the normalized source name. A valid name grants no merge permission. */
export const branchNameRule: Rule<ResolvedConfig> = {
  id: 'JANUS-BRANCH-001',
  name: 'Branch name and length',
  events: ['branch', 'pull_request'],
  evaluate({ event, config }) {
    if (event.kind !== 'branch' && event.kind !== 'pull_request') {
      return { status: 'skipped', reason: 'executor.eventNotApplicable' };
    }
    if (!config.checks.branchName) return { status: 'skipped', reason: 'branchName.disabled' };
    const name = event.source.name;
    if (typeof name !== 'string') return { status: 'failed', reason: 'branchName.invalid' };
    if (name.length > config.branches.maxLength) {
      return { status: 'failed', reason: 'branchName.tooLong' };
    }
    if (!classifyBranch(name, config.branches)) {
      return { status: 'failed', reason: 'branchName.invalid' };
    }
    return { status: 'passed' };
  },
};
