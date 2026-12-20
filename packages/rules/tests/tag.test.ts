import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry, type JanusEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { tagRule, versionRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const config = resolveConfig(undefined);
const registry = new RuleRegistry([tagRule]);
const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'master',
  sha: 'ab12'.repeat(10),
};
const prerelease = 'release/1.2.3';
const passed = [{ id: 'JANUS-TAG-001', status: 'passed' }];

function tag(version = '1.2.3', branch = 'master', prefix = 'v') {
  return {
    kind: 'tag',
    target: { ...target, name: branch },
    tag: { name: prefix + version, annotated: true, commitSha: target.sha },
  } as const;
}
function check(event: JanusEvent, settings = config) {
  return executeRules(registry, { config: settings, event });
}
function failure(reason: string) {
  return [{ id: 'JANUS-TAG-001', status: 'failed', reason }];
}

describe('A06 annotated tags', () => {
  it('checks an unsuffixed 0.x tag against production even during early adoption', () => {
    expect(check(tag('0.1.0'))).toEqual(passed);
    expect(check(tag('0.1.0', 'release/0.1.0'))).toEqual(failure('tag.production'));
    expect(check(tag('0.1.0', 'develop'))).toEqual(failure('tag.production'));
  });

  it.each(['tag', 'release'] as const)('checks stable and prerelease sources for %s', (kind) => {
    for (const version of ['1.2.3', '1.2.3-alpha.1', '1.2.3-beta.9', '1.2.3-rc.10']) {
      const stable = version === '1.2.3';
      const expected = stable ? 'master' : prerelease;
      for (const branch of [
        'master',
        'develop',
        prerelease,
        'hotfix/1.2.3',
        'release/1.2.4',
        'release/1.2.3-rc.10',
        'release/1.2.30',
        'refs/heads/' + expected,
        'Release/1.2.3',
        '',
      ]) {
        const event = tag(version, branch);
        const input = kind === 'release' ? { ...event, kind, version } : event;
        expect(check(input)).toEqual(
          branch === expected ? passed : failure(stable ? 'tag.production' : 'tag.prerelease'),
        );
      }
    }
  });

  it('uses the configured production branch and literal tag prefix', () => {
    const custom = resolveConfig({
      version: 1,
      branches: { production: 'prod/live' },
      tags: { prefix: 'app/v.' },
    });
    expect(check(tag('1.2.3', 'prod/live', 'app/v.'), custom)).toEqual(passed);
    expect(check(tag('1.2.3', 'master', 'app/v.'), custom)).toEqual(failure('tag.production'));
    expect(check(tag('1.2.3-rc.1', prerelease, 'app/v.'), custom)).toEqual(passed);
    expect(check(tag('1.2.3', 'prod/live', 'app/vX'), custom)).toEqual(failure('version.prefix'));
  });

  it('preserves large version components in the source branch', () => {
    const v = '1.0.9007199254740993';
    expect(check(tag(v + '-rc.1', 'release/' + v))).toEqual(passed);
    expect(check(tag(v + '-rc.1', 'release/1.0.9007199254740992'))).toEqual(
      failure('tag.prerelease'),
    );
  });

  it.each([false, null, undefined, 'true', 1])(
    'requires an explicit annotation flag, got %j',
    (annotated) => {
      const event = tag();
      const value = { ...event, tag: { ...event.tag, annotated } } as unknown as JanusEvent;
      expect(check(value)).toEqual(failure('tag.annotation'));
    },
  );

  it('rejects missing tag and target data without reporting an engine exception', () => {
    expect(check({ ...tag(), tag: null } as unknown as JanusEvent)).toEqual(
      failure('version.prefix'),
    );
    expect(check({ ...tag(), target: null } as unknown as JanusEvent)).toEqual(
      failure('tag.production'),
    );
    expect(check({ ...tag('1.2.3-beta.1'), target: null } as unknown as JanusEvent)).toEqual(
      failure('tag.prerelease'),
    );
  });
});

describe('A06 pinned commits', () => {
  function commits(sha: unknown, commitSha: unknown) {
    return check({
      ...tag(),
      target: { ...target, sha },
      tag: { ...tag().tag, commitSha },
    } as unknown as JanusEvent);
  }
  it.each([40, 64])(
    'compares the complete %i-digit ID regardless of hexadecimal case',
    (length) => {
      const sha = 'a'.repeat(length - 1) + '1';
      expect(commits(sha, sha.toUpperCase())).toEqual(passed);
      expect(commits(sha, 'a'.repeat(length - 1) + '2')).toEqual(failure('tag.commit'));
    },
  );
  it('does not treat one full ID as a prefix of another', () => {
    expect(commits('a'.repeat(40), 'a'.repeat(64))).toEqual(failure('tag.commit'));
  });
  it.each([
    '',
    'a'.repeat(7),
    'a'.repeat(39),
    'b'.repeat(41),
    'c'.repeat(63),
    'd'.repeat(65),
    '0'.repeat(40),
    '0'.repeat(64),
    'z'.repeat(40),
    target.sha + '\n',
    ' ' + target.sha,
    undefined,
    null,
    1,
    [target.sha],
  ])('rejects an invalid SHA at either end %j', (value) => {
    expect(commits(value, target.sha)).toEqual(failure('tag.invalidSha'));
    expect(commits(target.sha, value)).toEqual(failure('tag.invalidSha'));
    expect(commits(value, value)).toEqual(failure('tag.invalidSha'));
  });
});

describe('A06 independent execution and reporting', () => {
  it('skips unrelated events and honors the target switch', () => {
    const branch = { kind: 'branch', target, source: target } as const;
    const pr = { ...branch, kind: 'pull_request', number: 1, title: 'fix: test' } as const;
    for (const event of [branch, pr]) {
      expect(check(event)[0]).toMatchObject({
        status: 'skipped',
        reason: 'executor.eventNotApplicable',
      });
      expect(tagRule.evaluate({ config, event })).toEqual({
        status: 'skipped',
        reason: 'executor.eventNotApplicable',
      });
    }
    for (const settings of [
      resolveConfig({ version: 1, preset: 'Minimal' }),
      resolveConfig({ version: 1, preset: 'Strict', checks: { tag: false } }),
    ]) {
      expect(check(tag('bad'), settings)[0]).toMatchObject({
        status: 'skipped',
        reason: 'executor.disabled',
      });
    }
  });

  it('validates tag identity even with A05 disabled and no version history', () => {
    const settings = resolveConfig({ version: 1, preset: 'Minimal', checks: { tag: true } });
    expect(check(tag(), settings)).toEqual(passed);
    expect(check(tag('1.2.3', 'master', ''), settings)).toEqual(failure('version.prefix'));
    expect(check(tag('01.2.3'), settings)).toEqual(failure('version.invalid'));
    expect(check({ ...tag(), kind: 'release', version: '1.2.3-rc.1' }, settings)).toEqual(
      failure('version.mismatch'),
    );
  });

  it('blocks when either the history or the source check fails', () => {
    const both = new RuleRegistry([versionRule, tagRule]);
    for (const [branch, versions, expected] of [
      ['master', [], ['passed', 'passed']],
      ['develop', [], ['passed', 'failed']],
      ['master', ['1.2.3'], ['failed', 'passed']],
      ['develop', ['1.2.3'], ['failed', 'failed']],
    ] as const) {
      const event = { ...tag('1.2.3', branch), kind: 'release', version: '1.2.3' } as const;
      const results = executeRules(both, { config, event, facts: { versions } });
      expect(results.map((result) => result.status)).toEqual(expected);
      expect(renderReports(results).summary.canProceed).toBe(
        expected.every((status) => status === 'passed'),
      );
    }
  });

  it('provides safe bilingual explanations for both reports', () => {
    const secret = 'private-value';
    const t = tag();
    const cases = [
      [tag('1.2.3', 'master', secret), 'tags.prefix', '标签短名'],
      [tag(secret), 'X.Y.Z', '前导零'],
      [{ ...t, kind: 'release', version: secret }, 'without its configured prefix', '去掉配置前缀'],
      [{ ...t, tag: { ...t.tag, annotated: false } }, 'annotated tag', '附注标签'],
      [tag('1.2.3', secret), 'branches.production', '生产分支'],
      [tag('1.2.3-rc.1', secret), 'release/X.Y.Z', '预发布标签'],
      [{ ...t, tag: { ...t.tag, commitSha: secret } }, 'hexadecimal', '十六进制'],
      [{ ...t, tag: { ...t.tag, commitSha: 'b'.repeat(40) } }, 'differs', '不一致'],
    ] as const;
    for (const [event, en, zh] of cases) {
      for (const [locale, expected] of [
        ['en', en],
        ['zh-CN', zh],
      ] as const) {
        const report = renderReports(check(event), locale);
        expect(report.summary.canProceed).toBe(false);
        for (const output of [report.consoleText, report.markdown]) {
          expect(output).toContain(expected);
          for (const input of [
            secret,
            target.sha,
            'b'.repeat(40),
            t.tag.name,
            target.repository.fullName,
          ])
            expect(output).not.toContain(input);
        }
      }
    }
  });
});
