import type { ResolvedConfig } from '@janus/config';
import type { Rule } from '@janus/core';

const header = /^([a-z0-9]+(?:-[a-z0-9]+)*)(?:\(([^()]+)\))?!?: (\S.*)$/u;
const controlOrLineBreak = /[\p{Cc}\p{Zl}\p{Zp}]/u;

function validText(value: string): boolean {
  return value === value.trim() && /[^\s\p{Cf}]/u.test(value);
}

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

    const { title } = event;
    if (typeof title !== 'string' || controlOrLineBreak.test(title)) {
      return { status: 'failed', reason: 'pullRequestTitle.invalid' };
    }
    // Count Unicode code points so a supplementary character occupies one position.
    if ([...title].length > config.messages.titleMaxLength) {
      return { status: 'failed', reason: 'pullRequestTitle.tooLong' };
    }
    const [, type, scope, description] = header.exec(title) ?? [];
    if (
      !type ||
      !description ||
      !validText(description) ||
      (scope !== undefined && !validText(scope))
    ) {
      return { status: 'failed', reason: 'pullRequestTitle.invalid' };
    }
    if (!config.messages.types.includes(type)) {
      return { status: 'failed', reason: 'pullRequestTitle.type' };
    }
    return { status: 'passed' };
  },
};
