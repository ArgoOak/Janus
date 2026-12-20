import { Buffer } from 'node:buffer';
import { isRepositoryPath, type TagRef } from '@janus/core';
import { count, ensure, record, sha, text, type Reader } from './api.js';

interface Leaf {
  readonly object: string;
  readonly mode: string;
  readonly size?: number;
}
export type Tree = ReadonlyMap<string, Leaf>;

export async function readTree(api: Reader, commit: string): Promise<Tree> {
  const snapshot = await api.one('/git/commits/' + commit);
  ensure(sha(snapshot.sha) === commit);
  const root = sha(record(snapshot.tree).sha);
  const body = await api.one('/git/trees/' + root + '?recursive=1');
  ensure(sha(body.sha) === root && body.truncated === false && Array.isArray(body.tree));
  const entries = new Map<string, Leaf>();
  const paths = new Set<string>();
  for (const value of body.tree) {
    const item = record(value);
    const path = item.path;
    ensure(isRepositoryPath(path) && !paths.has(path));
    paths.add(path);
    const mode = text(item.mode);
    if (item.type === 'tree') {
      ensure(mode === '040000' && path !== '.github/janus.yml');
      continue;
    }
    ensure(path !== '.github');
    const object = sha(item.sha);
    if (item.type === 'commit' && mode === '160000') entries.set(path, { object, mode });
    else {
      ensure(item.type === 'blob' && ['100644', '100755', '120000'].includes(mode));
      entries.set(path, { object, mode, size: count(item.size) });
    }
  }
  return entries;
}

export function leaves(tree: Tree) {
  return Array.from(tree, ([path, entry]) =>
    entry.size === undefined || entry.mode === '120000' ? { path } : { path, size: entry.size },
  );
}

export async function blob(api: Reader, entry: Leaf, limit: number) {
  ensure(entry.size !== undefined && entry.size <= limit);
  const data = await api.one('/git/blobs/' + entry.object);
  ensure(
    sha(data.sha) === entry.object &&
      data.encoding === 'base64' &&
      data.size === entry.size &&
      typeof data.content === 'string',
  );
  const encoded = data.content.replace(/[\r\n]/g, '');
  const bytes = Buffer.from(encoded, 'base64');
  ensure(bytes.length === entry.size && bytes.toString('base64') === encoded);
  return bytes;
}

export function decode(bytes: Uint8Array) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

export async function readTag(api: Reader, name: string, after?: string): Promise<TagRef> {
  ensure(isRepositoryPath(name));
  const path = name.split('/').map(encodeURIComponent).join('/');
  const ref = await api.one('/git/ref/tags/' + path);
  ensure(ref.ref === 'refs/tags/' + name);
  let object = record(ref.object);
  const first = sha(object.sha);
  const seen = new Set<string>();
  while (object.type === 'tag') {
    const hash = sha(object.sha);
    ensure(!seen.has(hash) && seen.size < 8);
    seen.add(hash);
    const tag = await api.one('/git/tags/' + hash);
    ensure(sha(tag.sha) === hash && (seen.size > 1 || tag.tag === name));
    object = record(tag.object);
  }
  ensure(object.type === 'commit');
  const commitSha = sha(object.sha);
  ensure(!after || after === first || after === commitSha);
  return { name, commitSha, annotated: seen.size > 0 };
}
