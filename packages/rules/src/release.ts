import type { ResolvedConfig } from '@janus/config';
import {
  executeRules,
  isRepositoryPath,
  JANUS_ERRORS,
  JanusError,
  RuleRegistry,
  type JanusInput,
  type Rule,
  type RuleResult,
} from '@janus/core';

import { isCommitSha, tagRule } from './tag.js';
import { versionRule } from './version.js';

const scope = {
  events: ['release'],
  isEnabled: (config: ResolvedConfig) => config.checks.release,
} as const;

const invalidTree = { status: 'failed', reason: 'release.tree' } as const;

export const releaseFilesRule: Rule<ResolvedConfig> = {
  ...scope,
  id: 'JANUS-RELEASE-001',
  name: 'Release files and placeholders',
  requires: ['tree'],
  evaluate({ facts }) {
    if (!facts?.tree) return invalidTree;
    const seen = new Set<string>();
    let changelog = false;
    let license = false;
    let workflow = false;
    for (const entry of facts.tree) {
      if (!isRepositoryPath(entry?.path) || seen.has(entry.path)) return invalidTree;
      const { path, size } = entry;
      seen.add(path);
      if (/(?:^|\/)\.gitkeep$/i.test(path))
        return { status: 'failed', reason: 'release.placeholder' };
      if (size === undefined || !Number.isSafeInteger(size) || size <= 0) continue;
      if (path === 'CHANGELOG.md') changelog = true;
      if (path === 'LICENSE') license = true;
      if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)) workflow = true;
    }
    if (!changelog) return { status: 'failed', reason: 'release.changelog' };
    if (!license) return { status: 'failed', reason: 'release.license' };
    if (!workflow) return { status: 'failed', reason: 'release.workflow' };
    return { status: 'passed' };
  },
};

function validName(name: unknown): name is string {
  return (
    typeof name === 'string' && name.length > 0 && name.trim() === name && !/\p{Cc}/u.test(name)
  );
}

const invalidChecks = { status: 'failed', reason: 'release.checks' } as const;

export const releaseChecksRule: Rule<ResolvedConfig> = {
  ...scope,
  id: 'JANUS-RELEASE-002',
  name: 'Required checks on the release commit',
  requires: ['requiredChecks', 'checkResults'],
  evaluate({ facts, event }) {
    if (!facts?.requiredChecks?.length || !facts.checkResults) return invalidChecks;
    const required = new Set<string>();
    for (const name of facts.requiredChecks) {
      if (!validName(name) || required.has(name)) return invalidChecks;
      required.add(name);
    }
    const sha = event.target?.sha;
    if (!isCommitSha(sha)) return { status: 'failed', reason: 'release.commit' };
    // The adapter supplies only authoritative results for the required names.
    for (const result of facts.checkResults) {
      if (!required.delete(result?.name)) return invalidChecks;
      if (!isCommitSha(result.commitSha) || result.commitSha.toLowerCase() !== sha.toLowerCase())
        return { status: 'failed', reason: 'release.commit' };
      if (result.status !== 'passed') return { status: 'failed', reason: 'release.unsuccessful' };
    }
    if (required.size) return { status: 'failed', reason: 'release.missing' };
    return { status: 'passed' };
  },
};

const registry = new RuleRegistry([versionRule, tagRule, releaseFilesRule, releaseChecksRule]);

/** Run the complete release gate. A partial selection must never authorize a release. */
export function checkRelease(input: JanusInput<ResolvedConfig>): readonly RuleResult[] {
  if (input.event.kind !== 'release')
    throw new JanusError(JANUS_ERRORS.invalidEvent, 'Expected a release candidate.');
  const results = executeRules(registry, input);
  // Ordinary aggregation tolerates skips and warnings. Release requires explicit success.
  if (results.some(({ status }) => status === 'skipped' || status === 'warning')) {
    return [
      ...results,
      { id: 'JANUS-RELEASE-003', status: 'failed', reason: 'release.incomplete' },
    ];
  }
  return results;
}
