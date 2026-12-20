import { Buffer } from 'node:buffer';
import { executeRules, getPullRequestOrigin, JANUS_ERRORS, RuleRegistry } from '@janus/core';
import { readGitHubInput } from '@janus/github';
import { formatDiagnostic, renderReports } from '@janus/reporter';
import {
  checkRelease,
  commitMessageRule,
  fileRules,
  pullRequestSourceRule,
  tagRule,
} from '@janus/rules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repository = { id: '101', fullName: 'example/project' };
const repo = { id: 101, full_name: repository.fullName };
const root = 'https://api.github.com/repos/' + repository.fullName;
const base = 'a'.repeat(40),
  head = 'b'.repeat(40),
  file = 'c'.repeat(40),
  other = 'd'.repeat(40),
  object = 'e'.repeat(40);
const target = { repository, name: 'master', sha: base };
const pr = {
  number: 5,
  title: 'feat: sample',
  commits: 1,
  changed_files: 1,
  base: { ref: 'develop', sha: base, repo },
  head: {
    ref: 'feature/sample',
    sha: head,
    repo: { id: '9007199254740993', full_name: 'fork/project' },
  },
};
const payload = { repository: repo, number: 5, pull_request: pr };
const context = { eventName: 'pull_request', repository, payload } as const;
const release = {
  eventName: 'release',
  repository,
  target,
  payload: { repository: repo, action: 'published', release: { id: 15, tag_name: 'v1.0.0' } },
  requiredChecks: [{ name: 'quality', appId: '123' }],
} as const;
const check = {
  name: 'quality',
  app: { id: 123 },
  head_sha: base,
  status: 'completed',
  conclusion: 'success',
};
const runPath = '/commits/' + base + '/check-runs?filter=latest&per_page=100&page=1';
const versions = '/releases?per_page=100&page=1';
const files = '/pulls/5/files?per_page=100&page=1';
const commits = '/pulls/5/commits?per_page=100&page=1';
const registry = new RuleRegistry([pullRequestSourceRule, commitMessageRule, ...fileRules]);
const routes = new Map<string, () => Response>();
const requests: string[] = [];
function respond(path: string, value: unknown, next = false) {
  routes.set(path, () =>
    Response.json(value, {
      headers: next ? { link: '<https://outside.invalid/ignored>; rel="next"' } : {},
    }),
  );
}
function tree(commit: string, entries: unknown[], truncated = false) {
  const hash = commit === base ? '1'.repeat(40) : '2'.repeat(40);
  respond('/git/commits/' + commit, { sha: commit, tree: { sha: hash } });
  respond('/git/trees/' + hash + '?recursive=1', { sha: hash, truncated, tree: entries });
}
function leaf(path: string, sha = file, size = 1, mode = '100644') {
  return { path, sha, size, mode, type: 'blob' };
}
function storeFile(path: string, content: Buffer | string, sha = file) {
  const bytes = Buffer.from(content);
  respond('/git/blobs/' + sha, {
    sha,
    size: bytes.length,
    encoding: 'base64',
    content: bytes.toString('base64') + '\n',
  });
  return leaf(path, sha, bytes.length);
}
function config(value: string) {
  tree(base, [storeFile('.github/janus.yml', value, other)]);
}
function push(ref: string, after = base) {
  return {
    eventName: 'push',
    repository,
    target,
    payload: { repository: repo, ref, after, deleted: false },
  } as const;
}
function tag(name = 'v1.0.0', type = 'tag', hash = object) {
  respond('/git/ref/tags/' + name, { ref: 'refs/tags/' + name, object: { type, sha: hash } });
  respond('/git/tags/' + hash, { sha: hash, tag: name, object: { type: 'commit', sha: base } });
}
beforeEach(() => {
  routes.clear();
  requests.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      requests.push(url);
      if (!url.startsWith(root) || init.method !== 'GET' || init.redirect !== 'error')
        throw new Error('Invalid request');
      const handler = routes.get(url.slice(root.length));
      return Promise.resolve(handler ? handler() : new Response('secret error', { status: 404 }));
    }),
  );
  respond('', repo);
  tree(base, [leaf('LICENSE'), leaf('CHANGELOG.md'), leaf('.github/workflows/test.yaml')]);
  tree(head, [storeFile('note.txt', 'complete content')]);
  respond('/pulls/5', pr);
  respond(commits, [{ sha: head, commit: { message: 'feat: sample' } }]);
  respond(files, [{ filename: 'note.txt', sha: file, status: 'added', patch: 'partial' }]);
  respond(versions, []);
  tag();
  respond(runPath, { total_count: 1, check_runs: [check] });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('trusted pull request snapshots', () => {
  it('loads upstream policy, preserves fork IDs and reads full candidate blobs', async () => {
    config('version: 1\npreset: Strict');
    tree(head, [storeFile('note.txt', 'complete content'), leaf('.github/janus.yml', object)]);
    const input = await readGitHubInput(context, 'synthetic-token');
    expect(input.config.preset).toBe('Strict');
    expect(input.event.kind === 'pull_request' && getPullRequestOrigin(input.event)).toBe('fork');
    expect(input.event).toMatchObject({
      source: { repository: { id: '9007199254740993' } },
      target: { sha: base },
    });
    expect(input.facts?.files).toEqual([{ path: 'note.txt', content: 'complete content' }]);
    expect(renderReports(executeRules(registry, input)).summary.canProceed).toBe(true);
    expect(requests).not.toContain(root + '/git/blobs/' + object);
    expect(fetch).toHaveBeenCalledWith(
      root,
      expect.objectContaining({
        method: 'GET',
        redirect: 'error',
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer synthetic-token' },
      }),
    );
  });
  it('skips disabled groups on an upstream PR', async () => {
    config('version: 1\npreset: Minimal');
    const upstream = { ...pr, head: { ...pr.head, repo } };
    respond('/pulls/5', upstream);
    const input = await readGitHubInput({
      ...context,
      payload: { ...payload, pull_request: upstream },
    });
    expect(input.facts).toEqual({});
    expect(input.event.kind === 'pull_request' && getPullRequestOrigin(input.event)).toBe(
      'same-repository',
    );
    expect(requests).not.toContain(root + versions);
    expect(requests).not.toContain(root + '/git/commits/' + head);
  });
  it('paginates selected facts without following response URLs', async () => {
    respond('/pulls/5', { ...pr, commits: 2 });
    respond(commits, [{ sha: other, commit: { message: 'fix: first' } }], true);
    respond(commits.slice(0, -1) + '2', [{ sha: head, commit: { message: 'fix: last' } }]);
    const input = await readGitHubInput({ ...context, facts: ['commits'] });
    expect(input.facts).toEqual({
      commits: [
        { sha: other, message: 'fix: first' },
        { sha: head, message: 'fix: last' },
      ],
    });
    expect(requests.every((url) => url.startsWith(root))).toBe(true);
    expect(requests).not.toContain(root + files);
  });
  it('preserves rename endpoints, removals, binary files, symlinks and gitlinks', async () => {
    respond('/pulls/5', { ...pr, changed_files: 3 });
    tree(head, [
      { path: 'src', type: 'tree', mode: '040000' },
      storeFile('src/new', '<<<<<<< HEAD'),
      storeFile('img', Buffer.from([0, 1, 2]), other),
      leaf('link', file, 6, '120000'),
      { type: 'commit', mode: '160000', path: 'vendor', sha: other },
    ]);
    respond(files, [
      { filename: 'src/new', previous_filename: '.env', status: 'renamed', sha: file },
      { filename: 'gone', status: 'removed' },
      { filename: 'img', status: 'modified', sha: other },
    ]);
    const input = await readGitHubInput(context);
    expect(input.facts?.files).toEqual([
      { path: 'src/new', previousPath: '.env', content: '<<<<<<< HEAD' },
      { path: 'gone', kind: 'removed' },
      { path: 'img', kind: 'binary' },
    ]);
    expect(input.facts?.tree).toContainEqual({ path: 'vendor' });
    expect(input.facts?.tree).toContainEqual({ path: 'link' });
    expect(
      executeRules(registry, input)
        .slice(2, 4)
        .map((r) => r.status),
    ).toEqual(['failed', 'failed']);
  });
  it('rejects a head change during collection', async () => {
    let calls = 0;
    routes.set('/pulls/5', () =>
      Response.json(++calls === 1 ? pr : { ...pr, head: { ...pr.head, sha: other } }),
    );
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
  });
  it.each([0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1, '001', '2e4', null])(
    'rejects invalid IDs %j',
    async (value) => {
      await expect(
        readGitHubInput({
          ...context,
          payload: { ...payload, repository: { ...repo, id: value } },
        }),
      ).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
      expect(requests).toHaveLength(0);
    },
  );
  it.each(['../x', 'org/..', 'https://wrong.invalid', 'org/name/extra', 'org/name?query'])(
    'rejects malformed repository %s',
    async (full_name) => {
      await expect(
        readGitHubInput({
          ...context,
          payload: { ...payload, repository: { ...repo, full_name } },
        }),
      ).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
      expect(requests).toHaveLength(0);
    },
  );
  it('rejects an unexpected API repository or mismatched base', async () => {
    respond('', { ...repo, id: 123 });
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
    respond('', repo);
    respond('/pulls/5', { ...pr, base: { ...pr.base, ref: 'other' } });
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
  });
  it('blocks truncated or ambiguous trees and configuration symlinks', async () => {
    tree(base, [], true);
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
    tree(base, [leaf('a'), leaf('a')]);
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
    tree(base, [leaf('.github/janus.yml', file, 1, '120000')]);
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.configReadFailed);
  });
  it('blocks missing, oversized and malformed target blobs', async () => {
    for (const size of [1, 65537]) {
      tree(base, [leaf('.github/janus.yml', other, size)]);
      await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.configReadFailed);
    }
    config('version: 2');
    await expect(readGitHubInput(context)).rejects.toMatchObject(
      JANUS_ERRORS.unsupportedConfigVersion,
    );
  });
  it('preserves independent results when PR lists are partial or exceed limits', async () => {
    for (const [n, m] of [
      [251, 3001],
      [2, 2],
    ]) {
      respond('/pulls/5', { ...pr, commits: n, changed_files: m });
      const input = await readGitHubInput(context);
      expect(input.facts?.commits).toBeUndefined();
      expect(input.facts?.files).toBeUndefined();
      expect(input.facts?.versions).toEqual([]);
      expect(executeRules(registry, input)[1]?.error).toEqual(JANUS_ERRORS.missingFacts);
    }
  });
  it('never substitutes binary for malformed text, incomplete blobs or invalid renames', async () => {
    for (const bytes of [
      Buffer.from([255]),
      Buffer.from([254, 255, 0, 1]),
      Buffer.from([255, 254, 0, 1]),
    ]) {
      tree(head, [storeFile('note.txt', bytes)]);
      expect((await readGitHubInput(context)).facts?.files).toBeUndefined();
    }
    tree(head, [leaf('note.txt', file, 12)]);
    expect((await readGitHubInput(context)).facts?.files).toBeUndefined();
    respond(files, [{ filename: 'note.txt', status: 'renamed', sha: file }]);
    expect((await readGitHubInput(context)).facts?.files).toBeUndefined();
  });
  it('loads the candidate tree and blobs independently for individual rules', async () => {
    const treeInput = await readGitHubInput({ ...context, facts: ['tree'] });
    expect(treeInput.facts).toEqual({ tree: [{ path: 'note.txt', size: 16 }] });
    const fileInput = await readGitHubInput({ ...context, facts: ['files'] });
    expect(fileInput.facts).toEqual({ files: [{ path: 'note.txt', content: 'complete content' }] });
  });
  it('stops when a paginated endpoint never terminates', async () => {
    for (let i = 1; i <= 100; i++)
      respond(
        '/releases?per_page=100&page=' + i,
        [{ id: i, draft: false, tag_name: 'v1.0.' + i }],
        true,
      );
    expect((await readGitHubInput({ ...context, facts: ['versions'] })).facts).toEqual({});
    expect(requests.filter((u) => u.includes('/releases?'))).toHaveLength(100);
  });
  it('rejects a non-directory configuration parent and a broken tree', async () => {
    tree(base, [leaf('.github', other, 6, '120000')]);
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
    tree(base, [{ path: '.github/janus.yml', mode: '040000', type: 'tree' }]);
    await expect(readGitHubInput(context)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
  });
  it('sanitizes failed requests and localizes diagnostics', async () => {
    routes.set('', () => {
      throw new Error('private-value');
    });
    await expect(readGitHubInput(context, 'private-value')).rejects.toMatchObject({
      ...JANUS_ERRORS.githubSnapshot,
      message: 'Could not read the pinned GitHub snapshot.',
    });
    expect(formatDiagnostic(JANUS_ERRORS.githubSnapshot.code, 'zh-CN')).toContain('读取权限');
    expect(formatDiagnostic(JANUS_ERRORS.githubSnapshot.code)).toContain('read permissions');
  });
});

describe('push and release snapshots', () => {
  it('does not use a deleted release as a candidate', async () => {
    await expect(
      readGitHubInput({ ...release, payload: { ...release.payload, action: 'deleted' } }),
    ).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
  });
  it('uses the independent target and never rewrites a mismatched tag commit', async () => {
    tag('v1.0.0', 'tag', other);
    respond('/git/tags/' + other, {
      tag: 'v1.0.0',
      sha: other,
      object: { type: 'commit', sha: head },
    });
    expect(checkRelease(await readGitHubInput(release))[1]).toMatchObject({ reason: 'tag.commit' });
  });
  it('supports independent release inputs and skips disabled reads', async () => {
    expect((await readGitHubInput({ ...release, facts: ['versions'] })).facts).toEqual({
      versions: [],
    });
    expect(requests).not.toContain(root + runPath);
    config('version: 1\npreset: Minimal');
    requests.length = 0;
    expect((await readGitHubInput(release)).facts).toEqual({});
    expect(requests).not.toContain(root + versions);
  });
  it('keeps branch updates separate from trusted targets', async () => {
    expect((await readGitHubInput(push('refs/heads/feature/work', head))).event).toEqual({
      kind: 'branch',
      target,
      source: { name: 'feature/work', repository, sha: head },
    });
    await expect(readGitHubInput(push('refs/pull/3'))).rejects.toMatchObject(
      JANUS_ERRORS.githubSnapshot,
    );
    await expect(readGitHubInput(push('refs/heads/master', '0'.repeat(40)))).rejects.toMatchObject(
      JANUS_ERRORS.githubSnapshot,
    );
  });
  it('resolves annotated tag objects, accepts only matching push pins and detects cycles', async () => {
    const pushed = push('refs/tags/v1.0.0', object);
    const input = await readGitHubInput(pushed);
    expect(input.event).toMatchObject({ kind: 'tag', tag: { annotated: true, commitSha: base } });
    await expect(readGitHubInput(push('refs/tags/v1.0.0', head))).rejects.toMatchObject(
      JANUS_ERRORS.githubSnapshot,
    );
    respond('/git/tags/' + object, {
      tag: 'v1.0.0',
      sha: object,
      object: { type: 'tag', sha: object },
    });
    await expect(readGitHubInput(pushed)).rejects.toMatchObject(JANUS_ERRORS.githubSnapshot);
  });
  it('passes a lightweight tag to A06 for rejection', async () => {
    tag('v1.0.0', 'commit', base);
    const input = await readGitHubInput(push('refs/tags/v1.0.0'));
    expect(executeRules(new RuleRegistry([tagRule]), input)[0]).toMatchObject({
      reason: 'tag.annotation',
    });
  });
  it('excludes drafts and only the current release ID, preserving historical duplicates', async () => {
    respond(versions, [
      { id: 15, draft: false, tag_name: 'v1.0.0' },
      { id: 2, draft: true },
      { id: 3, draft: false, tag_name: 'tool-1' },
      { id: 4, draft: false, tag_name: 'v1.0.0-rc.1' },
    ]);
    let input = await readGitHubInput(release);
    expect(input.facts?.versions).toEqual(['1.0.0-rc.1']);
    expect(renderReports(checkRelease(input)).summary.canProceed).toBe(true);
    respond(versions, [{ id: 16, draft: false, tag_name: 'v1.0.0' }]);
    input = await readGitHubInput(release);
    expect(checkRelease(input)[0]).toMatchObject({ reason: 'version.duplicate' });
  });
  it('retains only required results from the expected app', async () => {
    respond(runPath, {
      total_count: 2,
      check_runs: [
        { ...check, app: { id: 456 } },
        { ...check, name: 'irrelevant' },
      ],
    });
    const input = await readGitHubInput(release);
    expect(input.facts?.checkResults).toEqual([]);
    expect(checkRelease(input)[3]).toMatchObject({ reason: 'release.missing' });
    const missing = await readGitHubInput({
      eventName: 'release',
      repository,
      target,
      payload: release.payload,
    });
    expect(checkRelease(missing)[3]?.missingFacts).toEqual(['requiredChecks', 'checkResults']);
  });
  it.each([
    ['success', 'passed'],
    ['skipped', 'skipped'],
    ['cancelled', 'cancelled'],
    ['neutral', 'failed'],
    ['failure', 'failed'],
    ['waiting', 'pending'],
  ])('normalizes %s', async (conclusion, expected) => {
    respond(runPath, {
      total_count: 1,
      check_runs: [
        { ...check, status: conclusion === 'waiting' ? 'in_progress' : 'completed', conclusion },
      ],
    });
    const input = await readGitHubInput(release);
    expect(input.facts?.checkResults?.[0]?.status).toBe(expected);
    expect(renderReports(checkRelease(input)).summary.canProceed).toBe(expected === 'passed');
  });
  it('blocks incomplete, stale and ambiguous check results', async () => {
    for (const rows of [[check, check], [{ ...check, head_sha: other }], []]) {
      respond(runPath, { total_count: rows.length || 1, check_runs: rows });
      const input = await readGitHubInput(release);
      expect(input.facts?.checkResults).toBeUndefined();
      expect(checkRelease(input)[3]?.error).toEqual(JANUS_ERRORS.missingFacts);
    }
  });
  it('does not turn missing pages into a first release', async () => {
    respond(versions, [{ draft: false, id: 1, tag_name: 'v1.0.0' }], true);
    const input = await readGitHubInput(release);
    expect(input.facts?.versions).toBeUndefined();
    expect(checkRelease(input)[0]?.error).toEqual(JANUS_ERRORS.missingFacts);
  });
});
