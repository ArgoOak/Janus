import { resolveConfig } from '@janus/config';
import {
  executeRules,
  JANUS_ERRORS,
  RuleRegistry,
  type JanusFacts,
  type PullRequestEvent,
} from '@janus/core';
import { renderReports } from '@janus/reporter';
import { fileRules } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const config = resolveConfig(undefined);
const sensitive = resolveConfig({
  version: 1,
  files: { sensitivePaths: ['private/', '项目/材料.pdf', 'one.txt'] },
});
const registry = new RuleRegistry(fileRules);
const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'develop',
  sha: 'a'.repeat(40),
};
const event: PullRequestEvent = {
  kind: 'pull_request',
  number: 1,
  title: 'fix: update files',
  target,
  source: { ...target, name: 'fix/sample', sha: 'b'.repeat(40) },
};

function check(facts: JanusFacts, settings = config) {
  return executeRules(registry, { config: settings, event, facts });
}
function tree(...paths: string[]) {
  return paths.map((path) => ({ path, size: 0 }));
}
const invalid = { status: 'failed', reason: 'files.invalidData' };

describe('A07 file facts', () => {
  it('requires complete collections and distinguishes them from empty results', () => {
    const results = check({});
    expect(results.map((result) => result.missingFacts)).toEqual([
      ['files'],
      ['files'],
      ['files', 'tree'],
      ['tree', 'versions'],
    ]);
    for (const result of results) expect(result.error).toEqual(JANUS_ERRORS.missingFacts);
    expect(renderReports(results).markdown).toContain('candidate file tree');
    expect(renderReports(results, 'zh-CN').consoleText).toContain('候选文件树');
    expect(renderReports(check({ files: [], tree: [], versions: [] })).summary.counts.passed).toBe(
      4,
    );
    for (const rule of fileRules) expect(rule.evaluate({ config, event })).toEqual(invalid);
  });

  it('skips disabled and unrelated checks before requesting facts', () => {
    const branch = { kind: 'branch', source: event.source, target } as const;
    for (const results of [
      check({}, resolveConfig({ version: 1, preset: 'Minimal' })),
      check({}, resolveConfig({ version: 1, preset: 'Strict', checks: { files: false } })),
      executeRules(registry, { config, event: branch }),
    ])
      expect(renderReports(results).summary).toMatchObject({
        canProceed: false,
        counts: { skipped: 4 },
        engineFailures: 0,
      });
  });

  it.each(['', '/root', 'C:/tmp/file', 'a\\b', './a', 'a/../b', 'a//b', 'a/', 'private\nx'])(
    'blocks malformed paths without normalizing %j',
    (path) => {
      const results = check({ files: [{ path, content: '' }], tree: tree(path), versions: [] });
      for (const result of results) expect(result).toMatchObject(invalid);
      expect(check({ files: [{ path: 'ok', previousPath: path }] })[0]).toMatchObject(invalid);
      expect(check({ files: [{ path }], tree: [] })[2]).toMatchObject(invalid);
    },
  );

  it('combines independent failures without disclosing paths or source text', () => {
    const results = check({
      files: [
        { path: 'private-token/.env', content: '<<<<<<< private-label\n::error::private-body' },
      ],
      tree: tree('private-token/.env', 'PRIVATE-TOKEN/other', 'data/.gitkeep', 'data/real'),
      versions: [],
    });
    expect(results.map((result) => result.status)).toEqual([
      'failed',
      'failed',
      'failed',
      'failed',
    ]);
    for (const locale of ['en', 'zh-CN'] as const) {
      const report = renderReports(results, locale);
      expect(report.summary).toMatchObject({
        policyFailures: 4,
        engineFailures: 0,
        canProceed: false,
      });
      for (const text of [report.consoleText, report.markdown]) {
        expect(text).not.toMatch(/private-|::error::/i);
        expect(text).toContain('files.sensitivePaths');
        expect(text).toContain('.gitkeep');
        expect(text).toContain(locale === 'en' ? 'conflict markers' : '冲突标记');
        expect(text).toContain(locale === 'en' ? 'casing' : '大小写');
      }
    }
    expect(
      renderReports([{ id: 'JANUS-REPO-004', status: 'failed', reason: 'private-data' }]).markdown,
    ).not.toContain('private-data');
  });
});

describe('sensitive paths', () => {
  it.each(['.env', 'config/.ENV.Local', 'cert.pem', 'app/Secret.KEY', 'demo.p12', 'key.pfx'])(
    'blocks %s and renames out of it even with no extra paths',
    (path) => {
      for (const file of [{ path }, { path: 'public.txt', previousPath: path }]) {
        expect(check({ files: [file] })[0]).toMatchObject({ reason: 'files.sensitive' });
      }
      expect(check({ files: [{ path, kind: 'removed' }] })[0]?.status).toBe('passed');
    },
  );

  it.each(['private/a', 'PRIVATE/a/b', '项目/材料.pdf', 'ONE.txt'])(
    'checks both rename endpoints and deletions against %s',
    (path) => {
      for (const file of [
        { path, previousPath: 'public' },
        { path: 'public', previousPath: path },
        { path, kind: 'removed' },
      ] as const) {
        expect(check({ files: [file] }, sensitive)[0]).toMatchObject({ reason: 'files.sensitive' });
      }
    },
  );

  it.each([
    '.env.example',
    'dev/.env.example',
    'secret.key.md',
    'private-archive/x',
    'one.txt.bak',
    'x/one.txt',
  ])('respects exact paths and directory boundaries for %s', (path) => {
    expect(check({ files: [{ path }] }, sensitive)[0]?.status).toBe('passed');
  });
});

describe('conflict markers', () => {
  it.each([
    '<<<<<<< HEAD',
    '>>>>>>> topic',
    '||||||| base',
    '<<<<<<<',
    '\uFEFF<<<<<<< HEAD',
    '<<<<<<<< longer',
  ])('detects line-start markers %j', (marker) => {
    const content = marker.startsWith('\uFEFF') ? marker : 'safe\r\n' + marker + '\r\n';
    expect(check({ files: [{ path: 'a', kind: 'text', content }] })[1]).toMatchObject({
      reason: 'files.conflict',
    });
  });

  it('accepts ordinary text, underline headings, binary files and removals', () => {
    expect(
      check({
        files: [
          { path: 'a', content: 'heading\n=======\ninline <<<<<<< HEAD\n<<<<<< short' },
          { path: 'empty', content: '' },
          { path: 'bin', kind: 'binary' },
          { path: 'old', kind: 'removed' },
        ],
      })[1]?.status,
    ).toBe('passed');
  });

  it.each([
    {},
    { kind: 'text' },
    { kind: 'binary', content: 'text' },
    { kind: 'removed', content: '' },
    { kind: 'unknown', content: '' },
  ])('blocks missing or inconsistent content in case %#', (file) => {
    expect(check({ files: [{ path: 'a', ...file }] } as JanusFacts)[1]).toMatchObject(invalid);
  });
});

describe('candidate tree', () => {
  it.each([
    ['A', 'a'],
    ['SRC/a', 'src/b'],
    ['dir', 'DIR/file'],
    ['dir', 'dir/file'],
    ['é', 'e\u0301'],
  ])('detects %s and %s in either order including unchanged paths', (left, right) => {
    for (const entries of [tree(left, right), tree(right, left)]) {
      expect(check({ files: [{ path: right }], tree: entries })[2]).toMatchObject({
        reason: 'files.collision',
      });
    }
  });

  it('allows a case-only rename if the old spelling no longer exists', () => {
    const results = check({
      files: [
        { path: 'src/a', previousPath: 'src/A', content: 'ok' },
        { path: 'old', kind: 'removed' },
      ],
      tree: tree('src/a', 'src/b'),
      versions: [],
    });
    expect(renderReports(results).summary.canProceed).toBe(true);
  });

  it('blocks duplicate entries or a tree inconsistent with the change list', () => {
    expect(check({ files: [], tree: tree('a', 'a') })[2]).toMatchObject(invalid);
    expect(check({ files: [{ path: 'a' }], tree: [] })[2]).toMatchObject(invalid);
    expect(check({ files: [{ path: 'a', kind: 'removed' }], tree: tree('a') })[2]).toMatchObject(
      invalid,
    );
  });

  it('allows zero-byte placeholders in empty sibling directories before release', () => {
    expect(
      check({ tree: tree('a/b/.gitkeep', 'a/c/.gitkeep', 'x/a', 'x/b'), versions: [] })[3]?.status,
    ).toBe('passed');
  });

  it.each(
    [
      tree('.gitkeep'),
      tree('a/.GITKEEP'),
      [{ path: 'a/.gitkeep', size: 1 }],
      tree('a/.gitkeep', 'a/x'),
      tree('a/b/c', 'a/.gitkeep'),
      tree('a/.gitkeep', 'a/b/.gitkeep'),
      tree('a/.gitkeep', 'a/.gitkeep'),
    ].map((entries) => ({ entries })),
  )('rejects invalid placeholders in case %#', ({ entries }) => {
    expect(check({ tree: entries, versions: [] })[3]).toMatchObject({
      reason: 'files.placeholder',
    });
  });

  it('requires a known placeholder size and rejects placeholders after a prerelease', () => {
    const entries = tree('a/.gitkeep');
    expect(check({ tree: [{ path: 'a/.gitkeep' }], versions: [] })[3]).toMatchObject(invalid);
    const results = check({ tree: entries, versions: ['1.0.0-alpha.1'], files: [] });
    expect(results[3]).toMatchObject({ reason: 'files.released' });
    expect(renderReports(results).consoleText).toContain('first release');
    expect(renderReports(results, 'zh-CN').markdown).toContain('首次发布');
    expect(
      renderReports(check({ files: [], tree: [{ path: 'x/.gitkeep' }], versions: [] })).markdown,
    ).toContain('byte sizes');
  });
});
