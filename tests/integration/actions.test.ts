import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const repo = { id: 101, full_name: 'example/project' };
const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const tree = 'c'.repeat(40);
const candidate = 'd'.repeat(40);
const object = 'e'.repeat(40);
const secret = 'synthetic-private-value';
const names = [
  ['branch-name', 'JANUS-BRANCH-001'],
  ['pull-request-source', 'JANUS-BRANCH-002'],
  ['pull-request-title', 'JANUS-PR-001'],
  ['commit-message', 'JANUS-COMMIT-001'],
  ['version', 'JANUS-VERSION-001'],
  ['tag', 'JANUS-TAG-001'],
  ['files', 'JANUS-REPO-004'],
  ['release', 'JANUS-RELEASE-002'],
] as const;

interface Fixture {
  event?: string;
  branch?: string;
  title?: string;
  message?: string;
  config?: string;
  noResults?: boolean;
  env?: Record<string, string>;
}

// Run only the distributed CommonJS file, with no checkout, inherited secrets or network.
function simulate(name: string, options: Fixture = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'janus-action-'));
  try {
    const meta = parse(readFileSync('actions/' + name + '/action.yml', 'utf8')) as {
      runs: { using: string; main: string };
      inputs: Record<string, { required: boolean; default?: string }>;
      outputs: Record<string, unknown>;
    };
    expect(meta.runs).toEqual({ using: 'node24', main: 'dist/index.cjs' });
    expect(meta.inputs.token?.default).toBe('$' + '{{ github.token }}');
    expect(Object.keys(meta.outputs)).toEqual(['status', 'can_proceed']);
    copyFileSync(join('actions', name, meta.runs.main), join(directory, 'action.cjs'));
    const event =
      options.event ??
      (name === 'release'
        ? 'release'
        : ['version', 'tag'].includes(name)
          ? 'push'
          : 'pull_request');
    const pr = {
      number: 7,
      title: options.title ?? 'feat: ' + secret,
      base: { repo, ref: options.branch ?? 'develop', sha: base },
      head: { repo: { id: 102, full_name: 'fork/demo' }, ref: 'feature/demo', sha: head },
      commits: 1,
      changed_files: 1,
    };
    const payload = {
      repository: repo,
      number: 7,
      pull_request: pr,
      action: 'published',
      release: { id: 8, tag_name: 'v1.0.0' },
      ref: name === 'branch-name' ? 'refs/heads/feature/demo' : 'refs/tags/v1.0.0',
      deleted: false,
      after: base,
    };
    const blob = (path: string, size = 1) => ({
      path,
      size,
      mode: '100644',
      type: 'blob',
      sha: object,
    });
    const data: Record<string, unknown> = {
      '': repo,
      ['/git/commits/' + base]: { sha: base, tree: { sha: tree } },
      ['/git/commits/' + head]: { sha: head, tree: { sha: candidate } },
      ['/git/trees/' + tree + '?recursive=1']: {
        sha: tree,
        truncated: false,
        tree: [
          blob('CHANGELOG.md'),
          blob('LICENSE'),
          blob('.github/workflows/ci.yml'),
          ...(options.config ? [blob('.github/janus.yml', Buffer.byteLength(options.config))] : []),
        ],
      },
      ['/git/trees/' + candidate + '?recursive=1']: { sha: candidate, truncated: false, tree: [] },
      ['/git/blobs/' + object]: {
        sha: object,
        encoding: 'base64',
        content: Buffer.from(options.config ?? '').toString('base64'),
        size: Buffer.byteLength(options.config ?? ''),
      },
      '/pulls/7': pr,
      '/pulls/7/commits?per_page=100&page=1': [
        { sha: head, commit: { message: options.message ?? 'feat: demo' } },
      ],
      '/pulls/7/files?per_page=100&page=1': [{ status: 'removed', filename: secret }],
      '/releases?per_page=100&page=1': [],
      '/git/ref/tags/v1.0.0': { ref: 'refs/tags/v1.0.0', object: { sha: object, type: 'tag' } },
      ['/git/tags/' + object]: {
        sha: object,
        tag: 'v1.0.0',
        object: { sha: base, type: 'commit' },
      },
      ['/commits/' + base + '/check-runs?filter=latest&per_page=100&page=1']: options.noResults
        ? { total_count: 0, check_runs: [] }
        : {
            total_count: 1,
            check_runs: [
              {
                name: 'quality',
                app: { id: 99 },
                head_sha: base,
                status: 'completed',
                conclusion: 'success',
              },
            ],
          },
    };
    const env: Record<string, string> = {
      GITHUB_EVENT_NAME: event,
      GITHUB_REPOSITORY: repo.full_name,
      GITHUB_REPOSITORY_ID: String(repo.id),
      GITHUB_EVENT_PATH: join(directory, 'event.json'),
      GITHUB_OUTPUT: join(directory, 'output'),
      GITHUB_STEP_SUMMARY: join(directory, 'summary'),
      INPUT_TOKEN: secret,
      INPUT_LOCALE: 'en',
    };
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    if (event !== 'pull_request') {
      env.INPUT_TARGET_BRANCH = 'master';
      env.INPUT_TARGET_SHA = base;
      expect(meta.inputs.target_sha).toBeDefined();
      expect(meta.inputs.target_branch).toBeDefined();
    }
    if (name === 'release') {
      expect(meta.inputs.required_checks?.required).toBe(true);
      env.INPUT_REQUIRED_CHECKS = JSON.stringify([{ name: 'quality', appId: '99' }]);
    }
    writeFileSync(join(directory, 'event.json'), JSON.stringify(payload));
    writeFileSync(join(directory, 'responses.json'), JSON.stringify(data));
    const run = spawnSync(
      process.execPath,
      [
        '-e',
        [
          "const data=require('./responses.json');",
          'globalThis.fetch=async (url,opts)=>{',
          "const prefix='https://api.github.com/repos/example/project';",
          "if(!url.startsWith(prefix)||opts.method!=='GET'||opts.redirect!=='error')throw new Error('Invalid request');",
          'return Response.json(data[url.slice(prefix.length)]);};',
          "require('./action.cjs');",
        ].join('\n'),
      ],
      { cwd: directory, encoding: 'utf8', timeout: 15000, env: { ...env, ...options.env } },
    );
    expect(run.error).toBeUndefined();
    const summary = readFileSync(join(directory, 'summary'), 'utf8');
    const outputs = readFileSync(join(directory, 'output'), 'utf8');
    for (const text of [summary, outputs, run.stdout, run.stderr])
      expect(text).not.toContain(secret);
    return { exit: run.status, summary, outputs, stdout: run.stdout, stderr: run.stderr };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it.each(names)('runs the isolated %s distribution and reports the selected policy', (name, id) => {
  const result = simulate(name);
  expect(result.exit, result.stderr).toBe(0);
  expect(result.summary).toContain(id);
  expect(result.stdout).toContain(id);
  expect(result.outputs).toBe('status=passed\ncan_proceed=true\n');
  if (name === 'release') expect(result.summary).toContain('JANUS-TAG-001');
});
it('supports branch pushes and independently pinned targets', () => {
  expect(simulate('branch-name', { event: 'push' }).exit).toBe(0);
});
it('rejects a tag pointing away from the trusted target', () => {
  expect(simulate('tag', { env: { INPUT_TARGET_SHA: head } }).exit).toBe(1);
});
it('honors the configured locale', () => {
  const config = 'version: 1\nlocale: zh-CN';
  expect(
    simulate('pull-request-source', { config, branch: 'master', env: { INPUT_LOCALE: '' } })
      .summary,
  ).toContain('阻断');
});
it('supports a presentation override without changing the title decision', () => {
  const result = simulate('pull-request-title', {
    config: 'version: 1\nlocale: zh-CN',
    title: secret,
  });
  expect(result.summary).toContain('BLOCK');
  expect(result.outputs).toBe('status=failed\ncan_proceed=false\n');
  expect(result.exit).toBe(1);
});
it('allows relaxed warnings', () => {
  const warning = simulate('commit-message', { message: secret });
  expect(warning.outputs).toBe('status=warning\ncan_proceed=true\n');
  expect(warning.exit).toBe(0);
});
it('blocks strict failures', () => {
  expect(
    simulate('commit-message', { message: secret, config: 'version: 1\npreset: Strict' }).exit,
  ).toBe(1);
});
it('never turns a skip into success', () => {
  const skip = simulate('files', { config: 'version: 1\npreset: Minimal' });
  expect(skip.outputs).toBe('status=skipped\ncan_proceed=false\n');
  expect(skip.exit).toBe(1);
});
it('rejects missing release results', () => {
  expect(simulate('release', { noResults: true }).exit).toBe(1);
});
it.each([
  { INPUT_REQUIRED_CHECKS: secret },
  { INPUT_REQUIRED_CHECKS: '[]' },
  { INPUT_REQUIRED_CHECKS: '[{}]' },
  { INPUT_TOKEN: '' },
  { INPUT_TARGET_BRANCH: '' },
  { INPUT_TARGET_SHA: '' },
  { INPUT_LOCALE: 'unknown' },
])('rejects malformed or incomplete release input %#', (env) => {
  const result = simulate('release', { env });
  expect(result.exit).toBe(1);
  expect(result.outputs).toBe('status=failed\ncan_proceed=false\n');
});
it('keeps a stable diagnostic on invalid target configuration', () => {
  const result = simulate('version', { config: 'version: 7' });
  expect(result.exit).toBe(1);
  expect(result.stderr).toContain('JANUS-ERR-CONFIG-019');
});

// Keep one isolated Action process per case, using the files linked in the guides.
describe.each(['Minimal', 'Standard', 'Strict'])('%s PR example', (preset) => {
  const config = readFileSync('configs/' + preset.toLowerCase() + '.yml', 'utf8');
  const checks = ['branch-name', 'pull-request-source'];
  if (preset !== 'Minimal') checks.push('pull-request-title', 'commit-message', 'files');

  it.each(checks)('allows a valid PR through %s', (name) => {
    expect(parse(config)).toEqual({ version: 1, preset });
    const result = simulate(name, { config });
    expect(result.exit, result.stderr).toBe(0);
    expect(result.outputs).toContain('can_proceed=true');
  });

  it('blocks a task targeting master', () => {
    expect(simulate('pull-request-source', { config, branch: 'master' }).exit).toBe(1);
  });

  if (preset === 'Minimal') return;
  it('blocks a malformed title', () => {
    expect(simulate('pull-request-title', { config, title: 'add demo' }).exit).toBe(1);
  });
  it('distinguishes a commit warning from a blocking error', () => {
    const commit = simulate('commit-message', { config, message: 'add demo' });
    expect(commit.exit).toBe(preset === 'Strict' ? 1 : 0);
    expect(commit.outputs).toBe(
      preset === 'Strict'
        ? 'status=failed\ncan_proceed=false\n'
        : 'status=warning\ncan_proceed=true\n',
    );
  });
});
