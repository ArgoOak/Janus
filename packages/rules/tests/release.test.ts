import { resolveConfig } from '@janus/config';
import {
  aggregateResults,
  executeRules,
  JANUS_ERRORS,
  RuleRegistry,
  type JanusFacts,
  type ReleaseCheck,
  type TreeEntry,
} from '@janus/core';
import { renderReports } from '@janus/reporter';
import { checkRelease, releaseChecksRule, releaseFilesRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const config = resolveConfig(undefined);
const target = {
  repository: { id: '101', fullName: 'example/private' },
  name: 'release/1.0.0',
  sha: 'ab'.repeat(20),
};
const event = {
  kind: 'release',
  target,
  version: '1.0.0-alpha.1',
  tag: { name: 'v1.0.0-alpha.1', annotated: true, commitSha: target.sha },
} as const;
const changelog = { path: 'CHANGELOG.md', size: 80 };
const license = { path: 'LICENSE', size: 120 };
const workflow = { path: '.github/workflows/ci.yml', size: 200 };
const tree = [changelog, license, workflow];
const quality = { name: 'internal-quality', status: 'passed', commitSha: target.sha } as const;
const policy = { ...quality, name: 'governance' };
const facts = {
  tree,
  versions: [],
  requiredChecks: [quality.name, policy.name],
  checkResults: [policy, quality],
};
const rules = new RuleRegistry([releaseFilesRule, releaseChecksRule]);
function run(overrides: JanusFacts = {}) {
  return checkRelease({ config, event, facts: { ...facts, ...overrides } });
}
function files(entries: readonly TreeEntry[]) {
  return run({ tree: entries })[2];
}
function checks(overrides: JanusFacts) {
  return run(overrides)[3];
}
const failure = (reason: string) => ({ status: 'failed', reason: 'release.' + reason });

describe('A08 release tree', () => {
  it.each(['.gitkeep', 'lib/.gitkeep', 'docs/empty/.GITKEEP'])(
    'rejects %s even on the first prerelease',
    (path) => {
      for (const versions of [[], ['0.1.0']]) {
        const results = run({ tree: [...tree, { path, size: 0 }], versions });
        expect(results[2]).toMatchObject(failure('placeholder'));
        expect(aggregateResults(results).canProceed).toBe(false);
      }
    },
  );
  it('permits other tracked leaves and nonempty YAML workflows', () => {
    expect(
      files([
        changelog,
        license,
        { ...workflow, path: '.github/workflows/checks.yaml' },
        { path: 'docs/.gitkeep.txt' },
        { path: 'src/empty', size: 0 },
      ]),
    ).toMatchObject({ status: 'passed' });
  });
  it.each(['../LICENSE', '/docs', 'a//b', 'a\\b', 'LICENSE'])(
    'rejects an invalid or duplicate entry %s',
    (path) => {
      expect(files([...tree, { path }])).toMatchObject(failure('tree'));
    },
  );
  it('requires the root documents and a workflow directly under the workflow directory', () => {
    expect(files([])).toMatchObject(failure('changelog'));
    expect(files([{ ...changelog, path: 'docs/CHANGELOG.md' }, license, workflow])).toMatchObject(
      failure('changelog'),
    );
    expect(files([changelog, { ...license, path: 'license' }, workflow])).toMatchObject(
      failure('license'),
    );
    for (const path of [
      '.github/workflows/subdir/ci.yml',
      'ci.yml',
      '.github/workflows/ci.yml.disabled',
    ]) {
      expect(files([changelog, license, { ...workflow, path }])).toMatchObject(failure('workflow'));
    }
    expect(files([{ path: 'CHANGELOG.md' }, license, workflow])).toMatchObject(
      failure('changelog'),
    );
  });
  it.each([0, -1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid or empty document sizes %s',
    (size) => {
      expect(files([{ ...changelog, size }, license, workflow])).toMatchObject(
        failure('changelog'),
      );
      expect(files([changelog, { ...license, size }, workflow])).toMatchObject(failure('license'));
      expect(files([changelog, license, { ...workflow, size }])).toMatchObject(failure('workflow'));
    },
  );
});

describe('A08 required results', () => {
  it('requires independently supplied names and exact result coverage', () => {
    expect(checks({ requiredChecks: [] })).toMatchObject(failure('checks'));
    expect(checks({ requiredChecks: [quality.name, quality.name] })).toMatchObject(
      failure('checks'),
    );
    expect(checks({ checkResults: [] })).toMatchObject(failure('missing'));
    expect(checks({ checkResults: [quality] })).toMatchObject(failure('missing'));
    expect(checks({ checkResults: [quality, quality] })).toMatchObject(failure('checks'));
    expect(
      checks({ checkResults: [quality, policy, { ...quality, name: 'extra' }] }),
    ).toMatchObject(failure('checks'));
    expect(
      checks({ checkResults: [{ ...quality, name: 'Internal-quality' }, policy] }),
    ).toMatchObject(failure('checks'));
    expect(checks({ checkResults: [null] as unknown as ReleaseCheck[] })).toMatchObject(
      failure('checks'),
    );
  });
  it.each(['', ' ', 'foo\nbar', ' quality', 'quality ', null, 2])(
    'rejects malformed required names %j',
    (name) => {
      expect(checks({ requiredChecks: [name] as string[] })).toMatchObject(failure('checks'));
    },
  );
  it.each(['failed', 'warning', 'pending', 'skipped', 'cancelled', 'success', true, undefined])(
    'does not accept status %j',
    (status) => {
      const result = { ...quality, status } as ReleaseCheck;
      expect(checks({ checkResults: [policy, result] })).toMatchObject(failure('unsuccessful'));
    },
  );
  it.each(['0'.repeat(40), 'c'.repeat(40), 'a'.repeat(64), 'short', null])(
    'rejects stale or invalid result commits %j',
    (commitSha) => {
      expect(
        checks({ checkResults: [policy, { ...quality, commitSha: commitSha as string }] }),
      ).toMatchObject(failure('commit'));
    },
  );
  it('validates target IDs and preserves frozen input order', () => {
    const bad = { ...event, target: { ...target, sha: 'abc' } };
    expect(checkRelease({ config, event: bad, facts })[3]).toMatchObject(failure('commit'));
    const checkResults = Object.freeze([
      { ...quality, commitSha: target.sha.toUpperCase() },
      policy,
    ]);
    expect(
      checks({ checkResults, requiredChecks: Object.freeze([policy.name, quality.name]) }),
    ).toMatchObject({ status: 'passed' });
    expect(checkResults[0]?.name).toBe(quality.name);
  });
});

describe('A08 complete release gate', () => {
  it('accepts complete prerelease and stable candidates with four independent results', () => {
    const stable = {
      ...event,
      version: '1.0.0',
      target: { ...target, name: 'master' },
      tag: { ...event.tag, name: 'v1.0.0' },
    };
    for (const candidate of [event, stable]) {
      const results = checkRelease({ config, event: candidate, facts });
      expect(results.map((result) => result.id)).toEqual([
        'JANUS-VERSION-001',
        'JANUS-TAG-001',
        'JANUS-RELEASE-001',
        'JANUS-RELEASE-002',
      ]);
      expect(aggregateResults(results)).toMatchObject({ canProceed: true, counts: { passed: 4 } });
    }
  });
  it('distinguishes missing collections from collected empty lists', () => {
    const results = checkRelease({ config, event });
    expect(results[2]).toMatchObject({ error: JANUS_ERRORS.missingFacts, missingFacts: ['tree'] });
    expect(results[3]).toMatchObject({
      error: JANUS_ERRORS.missingFacts,
      missingFacts: ['requiredChecks', 'checkResults'],
    });
    expect(aggregateResults(results)).toMatchObject({
      canProceed: false,
      engineFailures: 3,
      policyFailures: 0,
    });
    expect(renderReports(results).markdown).toContain('required check names');
    expect(renderReports(results, 'zh-CN').consoleText).toContain('必需检查清单、检查结果');
    expect(releaseFilesRule.evaluate({ config, event })).toEqual(failure('tree'));
    expect(releaseChecksRule.evaluate({ config, event })).toEqual(failure('checks'));
    expect(
      releaseChecksRule.evaluate({ config, event, facts: { requiredChecks: ['quality'] } }),
    ).toEqual(failure('checks'));
  });
  it('preserves all independent failures in the report', () => {
    const results = checkRelease({
      config,
      event: { ...event, target: { ...target, name: 'develop' } },
      facts: { ...facts, versions: [event.version], tree: [], checkResults: [] },
    });
    expect(results.map((result) => result.status === 'failed' && result.reason)).toEqual([
      'version.duplicate',
      'tag.prerelease',
      'release.changelog',
      'release.missing',
    ]);
    expect(renderReports(results).summary).toMatchObject({ canProceed: false, policyFailures: 4 });
  });
  it.each(['version', 'tag', 'release'] as const)(
    'does not grant release readiness with %s disabled',
    (key) => {
      const settings = resolveConfig({ version: 1, checks: { [key]: false } });
      const results = checkRelease({ config: settings, event, facts });
      expect(results.at(-1)).toEqual({ id: 'JANUS-RELEASE-003', ...failure('incomplete') });
      expect(aggregateResults(results).canProceed).toBe(false);
    },
  );
  it('skips standalone checks on other events and disabled profiles', () => {
    const tag = { kind: 'tag', tag: event.tag, target } as const;
    for (const input of [
      { config, event: tag },
      { config: resolveConfig({ version: 1, preset: 'Minimal' }), event },
    ]) {
      expect(executeRules(rules, input).map((r) => r.status)).toEqual(['skipped', 'skipped']);
    }
    expect(() => checkRelease({ config, event: tag, facts })).toThrowError(
      expect.objectContaining(JANUS_ERRORS.invalidEvent),
    );
  });
  it('explains failures in both languages without disclosing input', () => {
    const cases = [
      [run({ tree: [{ path: '../hidden' }] }), 'unique', '路径'],
      [run({ tree: [{ path: 'hidden/.gitkeep' }] }), 'first prerelease', '首次预发布'],
      [run({ tree: [] }), 'CHANGELOG.md', 'CHANGELOG.md'],
      [run({ tree: [changelog] }), 'LICENSE', 'LICENSE'],
      [run({ tree: [license, changelog] }), '.github/workflows', '.github/workflows'],
      [run({ requiredChecks: [] }), 'unique check names', '名称唯一'],
      [
        run({ checkResults: [{ ...quality, commitSha: 'bad' }] }),
        'pinned release commit',
        '发布提交',
      ],
      [
        run({ checkResults: [{ ...quality, status: 'pending' }] }),
        'finish successfully',
        '结束且成功',
      ],
      [run({ checkResults: [] }), 'missing required', '缺少必需'],
      [
        checkRelease({ config: resolveConfig({ version: 1, preset: 'Minimal' }), event }),
        'Enable and pass',
        '请启用',
      ],
    ] as const;
    for (const [results, en, zh] of cases) {
      for (const [locale, expected] of [
        ['en', en],
        ['zh-CN', zh],
      ] as const) {
        const report = renderReports(results, locale);
        expect(report.summary.canProceed).toBe(false);
        for (const output of [report.consoleText, report.markdown]) {
          expect(output).toContain(expected);
          for (const raw of [
            'hidden',
            quality.name,
            target.sha,
            event.tag.name,
            target.repository.fullName,
          ])
            expect(output).not.toContain(raw);
        }
      }
    }
  });
});
