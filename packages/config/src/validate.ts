import { JANUS_ERRORS, JanusError } from '@janus/core';
import type { ResolvedConfig } from './model.js';

const reserved = ['release', 'hotfix', 'spike'];
const token = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validRef(name: string): boolean {
  return (
    !name.startsWith('refs/') &&
    !name.startsWith('-') &&
    !name.endsWith('.') &&
    !name.includes('..') &&
    !name.includes('@{') &&
    !/[\p{Cc} ~^:?*[\\]/u.test(name) &&
    name.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'))
  );
}

function validPath(path: string): boolean {
  if (/^[a-z]:/i.test(path) || /[\\\p{Cc}]/u.test(path)) return false;
  // A single trailing slash denotes a directory. Never normalize traversal segments.
  const relative = path.endsWith('/') ? path.slice(0, -1) : path;
  return relative.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

function validateBranches({ branches, checks }: ResolvedConfig): void {
  const { production, integration, taskTypes, maxLength } = branches;
  const permanent = [production, integration];
  if (permanent.some((name) => name === 'HEAD' || !validRef(name))) {
    throw new JanusError(JANUS_ERRORS.invalidBranchName, 'Invalid long-lived branch name.');
  }
  if (taskTypes.some((type) => !token.test(type) || reserved.includes(type))) {
    throw new JanusError(JANUS_ERRORS.invalidTaskType, 'Invalid or reserved task type.');
  }
  const prefixes = [...reserved, ...taskTypes];
  if (
    production === integration ||
    production.startsWith(integration + '/') ||
    integration.startsWith(production + '/') ||
    prefixes.some((prefix) =>
      permanent.some((name) => name === prefix || name.startsWith(prefix + '/')),
    )
  ) {
    throw new JanusError(JANUS_ERRORS.branchConflict, 'Overlapping branch names or prefixes.');
  }

  // Include the shortest task suffix (/x) and the longest release prefix.
  if (
    checks.branchName &&
    (permanent.some((name) => name.length > maxLength) ||
      taskTypes.some((type) => type.length + '/x'.length > maxLength) ||
      maxLength < 'release/0.0.0'.length)
  ) {
    throw new JanusError(JANUS_ERRORS.branchLimitConflict, 'Branch length limit is too short.');
  }
}

/** Validate the effective policy after applying presets and repository overrides. */
export function validatePolicy(config: ResolvedConfig): void {
  validateBranches(config);
  const { checks, messages, tags, files } = config;
  if (messages.types.some((type) => !token.test(type))) {
    throw new JanusError(JANUS_ERRORS.invalidMessageType, 'Invalid message type.');
  }
  if (
    checks.pullRequestTitle &&
    messages.types.some((type) => type.length + ': x'.length > messages.titleMaxLength)
  ) {
    throw new JanusError(JANUS_ERRORS.titleLimitConflict, 'Title length limit is too short.');
  }
  if (files.sensitivePaths.some((path) => !validPath(path))) {
    throw new JanusError(JANUS_ERRORS.invalidSensitivePath, 'Invalid repository-relative path.');
  }
  if (!validRef(tags.prefix + '0.0.0')) {
    throw new JanusError(JANUS_ERRORS.invalidTagPrefix, 'Invalid version tag prefix.');
  }
  if (!Object.values(checks).some(Boolean)) {
    throw new JanusError(JANUS_ERRORS.noEnabledChecks, 'All check groups are disabled.');
  }
}
