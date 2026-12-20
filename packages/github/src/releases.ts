import type { ReleaseCheck } from '@janus/core';
import { ensure, id, record, sha, text, type Reader } from './api.js';

export interface RequiredCheck {
  readonly name: string;
  readonly appId: string;
}

export async function history(api: Reader, prefix: string, current?: string) {
  const versions: string[] = [];
  const seen = new Set<string>();
  for (const row of await api.list('/releases')) {
    const key = id(row.id);
    ensure(!seen.has(key) && typeof row.draft === 'boolean');
    seen.add(key);
    if (row.draft || key === current) continue;
    const name = text(row.tag_name);
    if (name.startsWith(prefix)) versions.push(name.slice(prefix.length));
  }
  return versions;
}

function status(row: Record<string, unknown>): ReleaseCheck['status'] {
  if (row.status !== 'completed') return 'pending';
  switch (row.conclusion) {
    case 'success':
      return 'passed';
    case 'skipped':
      return 'skipped';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'failed';
  }
}

export async function checks(api: Reader, commit: string, required: readonly RequiredCheck[]) {
  const apps = new Map<string, string>();
  for (const check of required) {
    const name = text(check.name);
    ensure(!apps.has(name));
    apps.set(name, id(check.appId));
  }
  const results: ReleaseCheck[] = [];
  const seen = new Set<string>();
  for (const row of await api.list('/commits/' + commit + '/check-runs')) {
    const name = text(row.name);
    if (!apps.has(name) || id(record(row.app).id) !== apps.get(name)) continue;
    const commitSha = sha(row.head_sha);
    ensure(commitSha === commit && !seen.has(name));
    seen.add(name);
    results.push({ name, commitSha, status: status(row) });
  }
  return results;
}
