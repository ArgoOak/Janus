import { JANUS_ERRORS, JanusError, type Repository } from '@janus/core';

export function ensure(ok: unknown): asserts ok {
  if (!ok)
    throw new JanusError(JANUS_ERRORS.githubSnapshot, 'Invalid or incomplete GitHub snapshot.');
}

export function record(value: unknown): Record<string, unknown> {
  ensure(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

export function text(value: unknown): string {
  ensure(typeof value === 'string' && value.length > 0);
  return value;
}

export function count(value: unknown): number {
  ensure(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
  return value;
}

export function id(value: unknown) {
  const decimal = typeof value === 'number' ? String(count(value)) : text(value);
  ensure(/^[1-9][0-9]*$/.test(decimal));
  return decimal;
}

export function sha(value: unknown) {
  const hex = text(value);
  ensure(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hex) && !/^0+$/.test(hex));
  return hex.toLowerCase();
}

export function repository(value: unknown): Repository {
  const data = record(value);
  const fullName = text(data.full_name);
  ensure(/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(fullName) && !/\/\.{1,2}$/.test(fullName));
  return { id: id(data.id), fullName };
}

export function sameRepo(left: Repository, right: Repository) {
  ensure(left.id === right.id && left.fullName.toLowerCase() === right.fullName.toLowerCase());
}

/** All request paths are constructed locally. Never follow a URL from a payload or Link header. */
export function reader(repo: Repository, token?: string) {
  const root = 'https://api.github.com/repos/' + repo.fullName;
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  async function get(path: string) {
    try {
      const response = await fetch(root + path, {
        method: 'GET',
        redirect: 'error',
        headers,
        signal: AbortSignal.timeout(30000),
      });
      ensure(response.status === 200);
      const data: unknown = await response.json();
      return { data, next: /;\s*rel="next"/i.test(response.headers.get('link') ?? '') };
    } catch {
      throw new JanusError(
        JANUS_ERRORS.githubSnapshot,
        'Could not read the pinned GitHub snapshot.',
      );
    }
  }

  async function one(path: string) {
    return record((await get(path)).data);
  }

  async function list(path: string, expected?: number) {
    const items: Record<string, unknown>[] = [];
    for (let page = 1; page <= 100; page++) {
      const checks = path.endsWith('/check-runs');
      const response = await get(
        path + '?' + (checks ? 'filter=latest&' : '') + 'per_page=100&page=' + page,
      );
      let rows = response.data;
      if (checks) {
        const body = record(rows);
        const total = count(body.total_count);
        expected ??= total;
        ensure(expected === total);
        rows = body.check_runs;
      }
      ensure(Array.isArray(rows) && rows.length <= 100);
      for (const row of rows) items.push(record(row));
      if (!response.next) {
        ensure(expected === undefined || items.length === expected);
        return items;
      }
      ensure(rows.length > 0 && (expected === undefined || items.length < expected));
    }
    throw new JanusError(JANUS_ERRORS.githubSnapshot, 'GitHub page limit exceeded.');
  }
  return { one, list };
}
export type Reader = ReturnType<typeof reader>;
