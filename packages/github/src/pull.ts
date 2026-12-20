import {
  isRepositoryPath,
  type BranchRef,
  type FileChange,
  type PullRequestEvent,
  type Repository,
} from '@janus/core';
import { count, ensure, record, repository, sameRepo, sha, text, type Reader } from './api.js';
import { blob, decode, type Tree } from './git.js';

function branch(input: unknown): BranchRef {
  const data = record(input);
  return { repository: repository(data.repo), name: text(data.ref), sha: sha(data.sha) };
}

export function pull(value: unknown, repo: Repository, number: number): PullRequestEvent {
  const data = record(value);
  const target = branch(data.base);
  sameRepo(repo, target.repository);
  ensure(number > 0 && data.number === number && typeof data.title === 'string');
  return { kind: 'pull_request', target, source: branch(data.head), number, title: data.title };
}

/** The paginated PR endpoints are mutable. Reject a changed base, source or title. */
export async function verifyPull(api: Reader, event: PullRequestEvent) {
  const data = await api.one('/pulls/' + event.number);
  const current = pull(data, event.target.repository, event.number);
  sameRepo(current.source.repository, event.source.repository);
  ensure(
    current.title === event.title &&
      current.source.sha === event.source.sha &&
      current.target.sha === event.target.sha &&
      current.source.name === event.source.name &&
      current.target.name === event.target.name,
  );
  return data;
}

export async function commits(api: Reader, event: PullRequestEvent, total: unknown) {
  const length = count(total);
  ensure(length > 0 && length <= 250);
  const rows = await api.list('/pulls/' + event.number + '/commits', length);
  const seen = new Set<string>();
  const results = rows.map((row) => {
    const hash = sha(row.sha);
    const message = record(row.commit).message;
    ensure(!seen.has(hash) && typeof message === 'string');
    seen.add(hash);
    return { sha: hash, message };
  });
  ensure(seen.has(event.source.sha));
  return results;
}

export async function changes(api: Reader, event: PullRequestEvent, total: unknown, tree: Tree) {
  const length = count(total);
  ensure(length <= 3000);
  const rows = await api.list('/pulls/' + event.number + '/files', length);
  const seen = new Set<string>();
  const results: FileChange[] = [];
  let remaining = 32 * 1024 * 1024;
  for (const row of rows) {
    const path = row.filename;
    ensure(isRepositoryPath(path) && !seen.has(path));
    seen.add(path);
    if (row.status === 'removed') {
      ensure(!tree.has(path));
      results.push({ path, kind: 'removed' });
      continue;
    }
    ensure(['added', 'modified', 'renamed', 'copied', 'changed'].includes(text(row.status)));
    const entry = tree.get(path);
    ensure(entry && sha(row.sha) === entry.object);
    const old = row.previous_filename;
    if (row.status === 'renamed' || old !== undefined) ensure(isRepositoryPath(old));
    const names = typeof old === 'string' ? { path, previousPath: old } : { path };
    const bytes = await blob(api, entry, Math.min(remaining, 4 * 1024 * 1024));
    remaining -= bytes.length;
    // Do not treat an invalid text encoding or a missing patch as proof of binary data.
    if (bytes.includes(0)) {
      ensure(
        !(bytes[0] === 0xff && bytes[1] === 0xfe) && !(bytes[0] === 0xfe && bytes[1] === 0xff),
      );
      results.push({ ...names, kind: 'binary' });
    } else results.push({ ...names, content: decode(bytes) });
  }
  return results;
}
