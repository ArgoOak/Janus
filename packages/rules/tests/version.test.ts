import { resolveConfig } from '@janus/config';
import { executeRules, JANUS_ERRORS, RuleRegistry, type JanusEvent } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { versionRule } from '@janus/rules';
import { describe, expect, it } from 'vitest';

const config = resolveConfig(undefined);
const registry = new RuleRegistry([versionRule]);
const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'master',
  sha: 'a'.repeat(40),
};
function tag(name: string) {
  return { kind: 'tag', target, tag: { name, commitSha: target.sha, annotated: true } } as const;
}
function release(version: string, name = 'v' + version) {
  return { ...tag(name), kind: 'release', version } as const;
}
function check(event: JanusEvent, versions: readonly string[] = [], settings = config) {
  return executeRules(registry, { event, config: settings, facts: { versions } });
}
const passed = [{ id: 'JANUS-VERSION-001', status: 'passed' }];
const failure = (reason: string) => [
  { id: 'JANUS-VERSION-001', status: 'failed', reason: 'version.' + reason },
];

describe('A05 version contract', () => {
  it.each(['0.0.0', '0.1.0', '1.0.0-alpha.1', '1.0.0-beta.12', '1.0.0-rc.1', '42.12.108'])(
    'accepts %s in either event',
    (version) => {
      expect(check(tag('v' + version))).toEqual(passed);
      expect(check(release(version))).toEqual(passed);
    },
  );

  it.each([
    '',
    '1',
    '1.0',
    '1.2.3.4',
    '01.0.0',
    '1.00.0',
    '1.0.01',
    '-1.0.0',
    '1.2.-3',
    '1.2.３',
    'v1.2.3',
    ' 1.2.3',
    '1.2.3\n',
    '1.2.3 ',
    '1.2.3+build',
    '1.2.3-rc.1+sha',
    '1.2.3-dev.1',
    '1.2.3-Alpha.1',
    '1.2.3-RC.1',
    '1.2.3-alpha',
    '1.2.3-beta.0',
    '1.2.3-rc.01',
    '1.2.3-alpha.-1',
    '1.2.3-rc.1.1',
    '1.2.3-rc1',
    '1.2.3-beta.１',
  ])('rejects noncanonical %j', (version) => {
    expect(check(tag('v' + version))).toEqual(failure('invalid'));
    expect(check(release(version))).toEqual(failure('invalid'));
  });

  it('checks the configured prefix literally, once and only on the tag', () => {
    const custom = resolveConfig({ version: 1, tags: { prefix: 'project/v.' } });
    expect(check(release('1.0.0', 'project/v.1.0.0'), ['1.0.0-rc.1'], custom)).toEqual(passed);
    for (const name of [
      'project/vX1.0.0',
      'project/V.1.0.0',
      'v1.0.0',
      'refs/tags/project/v.1.0.0',
    ]) {
      expect(check(tag(name), [], custom)).toEqual(failure('prefix'));
    }
    expect(check(release('v1.0.0', 'v1.0.0'))).toEqual(failure('mismatch'));
    expect(check(release('1.0.0', 'v1.0.0-rc.1'))).toEqual(failure('mismatch'));
  });

  it('handles malformed adapter input without an exception', () => {
    for (const value of [null, undefined, 1, ['1.0.0']]) {
      expect(check(tag(value as unknown as string))).toEqual(failure('prefix'));
      expect(check(release('1.0.0'), [value as unknown as string])).toEqual(failure('history'));
    }
    expect(check({ ...tag('v1.0.0'), tag: undefined } as unknown as JanusEvent)).toEqual(
      failure('prefix'),
    );
    expect(versionRule.evaluate({ config, event: tag('v1.0.0') })).toEqual({
      status: 'failed',
      reason: 'version.history',
    });
  });

  it('requires a complete history and distinguishes a first release from missing facts', () => {
    expect(check(release('1.0.0'), [])).toEqual(passed);
    const result = executeRules(registry, { config, event: tag('v1.0.0') });
    expect(result[0]).toMatchObject({
      status: 'failed',
      missingFacts: ['versions'],
      error: JANUS_ERRORS.missingFacts,
    });
    for (const value of ['v1.0.0', '1.0', '1.0.0-RC.2', '2.0.0+build', '']) {
      expect(check(tag('v1.0.0'), ['1.0.0', value])).toEqual(failure('history'));
    }
  });

  it('checks event and target switches before requiring versions', () => {
    const branch = { kind: 'branch', target, source: target } as const;
    const pr = { ...branch, kind: 'pull_request', number: 1, title: 'fix: test' } as const;
    for (const event of [branch, pr]) {
      expect(executeRules(registry, { config, event })[0]).toMatchObject({
        status: 'skipped',
        reason: 'executor.eventNotApplicable',
      });
      expect(versionRule.evaluate({ config, event })).toEqual({
        status: 'skipped',
        reason: 'executor.eventNotApplicable',
      });
    }
    for (const settings of [
      resolveConfig({ version: 1, preset: 'Minimal' }),
      resolveConfig({ version: 1, preset: 'Strict', checks: { version: false } }),
    ]) {
      expect(
        executeRules(registry, { config: settings, event: release('1.0.0') })[0],
      ).toMatchObject({ status: 'skipped', reason: 'executor.disabled' });
    }
    const enabled = resolveConfig({ version: 1, preset: 'Minimal', checks: { version: true } });
    expect(check(tag('bad'), [], enabled)).toEqual(failure('prefix'));
  });
});

describe('A05 release lines', () => {
  const ordered = [
    '1.0.0-alpha.1',
    '1.0.0-alpha.9',
    '1.0.0-alpha.10',
    '1.0.0-alpha.9007199254740992',
    '1.0.0-alpha.9007199254740993',
    '1.0.0-beta.1',
    '1.0.0-beta.2',
    '1.0.0-rc.1',
    '1.0.0-rc.11',
    '1.0.0',
    '1.0.1-alpha.1',
    '1.0.1',
    '1.0.9',
    '1.0.10',
    '1.0.9007199254740992',
    '1.0.9007199254740993',
  ];
  it.each(ordered)('compares %s with every stage and patch in the fixture', (candidate) => {
    const current = ordered.indexOf(candidate);
    for (const [index, previous] of ordered.entries()) {
      const expected =
        current === index ? failure('duplicate') : current < index ? failure('regression') : passed;
      expect(check(release(candidate), [previous])).toEqual(expected);
      expect(check(tag('v' + candidate), [previous])).toEqual(expected);
    }
  });

  it('accepts parallel maintenance and keeps large line numbers distinct', () => {
    expect(check(release('1.2.4'), ['2.0.0', '1.20.42', '1.3.9', '1.2.3'])).toEqual(passed);
    expect(check(release('1.9007199254740992.0'), ['1.9007199254740993.1'])).toEqual(passed);
    expect(check(release('9007199254740992.1.0'), ['9007199254740993.1.1'])).toEqual(passed);
  });

  it('uses the entire unsorted history without sorting or mutating it', () => {
    for (const history of [
      Object.freeze(['1.0.4', '1.0.2', '1.0.0']),
      Object.freeze(['1.0.0', '1.0.2', '1.0.4']),
    ]) {
      expect(check(release('1.0.2'), history)).toEqual(failure('duplicate'));
      expect(check(release('1.0.3'), history)).toEqual(failure('regression'));
      expect(check(release('1.0.5'), history)).toEqual(passed);
    }
  });

  it('renders bilingual recovery guidance without echoing any raw input', () => {
    const secret = 'private-input';
    const cases = [
      [check(tag(secret)), 'tags.prefix', '标签短名'],
      [check(tag('v' + secret)), 'X.Y.Z', '前导零'],
      [check(release(secret, 'v1.0.0')), 'without its configured prefix', '去掉配置前缀'],
      [check(release('1.0.0'), [secret]), 'previous versions', '历史版本'],
      [check(release('1.0.0'), ['1.0.0']), 'already exists', '已存在'],
      [check(release('1.0.0'), ['1.0.1']), 'higher patch', '提高补丁号'],
    ] as const;
    for (const [results, en, zh] of cases) {
      for (const [locale, message] of [
        ['en', en],
        ['zh-CN', zh],
      ] as const) {
        const report = renderReports(results, locale);
        expect(report.summary.canProceed).toBe(false);
        for (const output of [report.consoleText, report.markdown]) {
          expect(output).toContain(message);
          expect(output).not.toContain(secret);
          expect(output).not.toContain('1.0.0');
        }
      }
    }
  });
});
