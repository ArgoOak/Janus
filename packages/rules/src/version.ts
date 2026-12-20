import type { ResolvedConfig } from '@janus/config';
import type { JanusEvent, Rule } from '@janus/core';

const pattern =
  /^((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))\.(0|[1-9][0-9]*)(?:-(alpha|beta|rc)\.([1-9][0-9]*))?$/;
const stages = ['alpha', 'beta', 'rc', 'stable'];

/** Keep decimal components as strings, including numbers beyond Number.MAX_SAFE_INTEGER. */
export function parseVersion(value: unknown) {
  if (typeof value !== 'string') return;
  const [, line, patch, stage = 'stable', sequence = '0'] = pattern.exec(value) ?? [];
  if (!line || !patch) return;
  return { line, patch, stage, sequence };
}

type Version = NonNullable<ReturnType<typeof parseVersion>>;

/** A05 and A06 must agree on the candidate even when only one rule is enabled. */
export function readCandidate(
  event: Extract<JanusEvent, { kind: 'tag' | 'release' }>,
  prefix: string,
): Version | 'version.prefix' | 'version.invalid' | 'version.mismatch' {
  const name = event.tag?.name;
  if (typeof name !== 'string' || !name.startsWith(prefix)) return 'version.prefix';
  const value = name.slice(prefix.length);
  const candidate = parseVersion(value);
  if (!candidate) return 'version.invalid';
  if (event.kind === 'release' && event.version !== value) return 'version.mismatch';
  return candidate;
}

// Canonical decimal strings have no leading zeros.
function compareDigits(left: string, right: string) {
  if (left.length !== right.length) return left.length - right.length;
  return left === right ? 0 : left < right ? -1 : 1;
}

function compareOnLine(left: Version, right: Version) {
  return (
    compareDigits(left.patch, right.patch) ||
    stages.indexOf(left.stage) - stages.indexOf(right.stage) ||
    compareDigits(left.sequence, right.sequence)
  );
}

export const versionRule: Rule<ResolvedConfig> = {
  id: 'JANUS-VERSION-001',
  name: 'Release version and prerelease order',
  events: ['tag', 'release'],
  isEnabled: (config) => config.checks.version,
  requires: ['versions'],
  evaluate({ event, config, facts }) {
    if (event.kind !== 'tag' && event.kind !== 'release')
      return { status: 'skipped', reason: 'executor.eventNotApplicable' };
    const candidate = readCandidate(event, config.tags.prefix);
    if (typeof candidate === 'string') return { status: 'failed', reason: candidate };

    if (!facts?.versions) return { status: 'failed', reason: 'version.history' };
    // History may arrive in any order. Prefer a duplicate over a generic regression.
    let duplicate = false;
    let regression = false;
    for (const previous of facts.versions) {
      const existing = parseVersion(previous);
      if (!existing) return { status: 'failed', reason: 'version.history' };
      if (existing.line !== candidate.line) continue;
      const order = compareOnLine(candidate, existing);
      if (order === 0) duplicate = true;
      if (order < 0) regression = true;
    }
    if (duplicate) return { status: 'failed', reason: 'version.duplicate' };
    if (regression) return { status: 'failed', reason: 'version.regression' };
    return { status: 'passed' };
  },
};
