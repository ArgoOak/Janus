import {
  loadTargetConfig,
  resolveConfig,
  type AuthorizedInputs,
  type ConfigReader,
  type ResolvedConfig,
} from '@janus/config';
import {
  executeRules,
  JANUS_ERRORS,
  RuleRegistry,
  type PullRequestEvent,
  type Rule,
} from '@janus/core';
import { renderReports } from '@janus/reporter';
import { describe, expect, it, vi } from 'vitest';

const path = '.github/janus.yml';
const target = {
  name: 'develop',
  repository: { id: '101', fullName: 'example/demo' },
  sha: 'a'.repeat(40),
};
const event: PullRequestEvent = {
  kind: 'pull_request',
  number: 1,
  title: 'test: change configuration',
  source: { ...target, name: 'test/sample', sha: 'b'.repeat(40) },
  target,
};
const targetRequest = { repositoryId: target.repository.id, sha: target.sha, path };
const protectedFile = `version: 1
preset: Strict
files:
  sensitivePaths: [${path}]`;
const relaxedFile = 'version: 1\nfiles: { sensitivePaths: [] }';

// A test-only rule makes the effective configuration observable in both reports.
function pipeline() {
  const read = vi.fn<ConfigReader>();
  const evaluate = vi.fn<Rule<ResolvedConfig>['evaluate']>(({ config, facts }) => {
    const match = facts?.files?.find((file) => config.files.sensitivePaths.includes(file.path));
    return match
      ? { status: 'failed', reason: 'sample.sensitiveFile', actual: match.path }
      : { status: 'passed' };
  });
  const registry = new RuleRegistry<ResolvedConfig>([
    {
      id: 'JANUS-REPO-001',
      name: 'Sample sensitive file check',
      events: ['pull_request'],
      requires: ['files'],
      evaluate,
    },
  ]);
  async function run(pr: PullRequestEvent, inputs: AuthorizedInputs = {}) {
    const config = resolveConfig(await loadTargetConfig(pr, read), inputs);
    const results = executeRules(registry, { event: pr, config, facts: { files: [{ path }] } });
    return renderReports(results, config.locale);
  }
  return { read, evaluate, run };
}

describe('trusted configuration through execution and reporting', () => {
  it('runs Standard on confirmed absence even when the PR adds a configuration', async () => {
    const { read, evaluate, run } = pipeline();
    read.mockResolvedValue({ kind: 'missing' });
    const report = await run(event);
    expect(read.mock.calls).toEqual([[targetRequest]]);
    expect(evaluate.mock.calls[0]?.[0].config).toMatchObject({
      preset: 'Standard',
      branches: { production: 'master', integration: 'develop' },
      checks: { files: true },
    });
    expect(report.summary).toMatchObject({ canProceed: true, counts: { passed: 1 } });
    expect(report.consoleText).toContain('ALLOW');
  });

  it.each([
    { origin: 'same-repository', repository: target.repository },
    { origin: 'fork', repository: { id: '202', fullName: 'contributor/demo' } },
  ])(
    'ignores a weaker $origin PR configuration until the target changes',
    async ({ repository }) => {
      const { read, run } = pipeline();
      const pr = { ...event, source: { ...event.source, repository } };
      const updated = { ...target, sha: 'c'.repeat(40) };
      const snapshots = new Map([
        [target, protectedFile],
        [pr.source, relaxedFile],
        [updated, relaxedFile],
      ]);
      read.mockImplementation(({ repositoryId, sha }) => {
        for (const [ref, text] of snapshots) {
          if (ref.repository.id === repositoryId && ref.sha === sha) {
            return Promise.resolve({ kind: 'found', text });
          }
        }
        throw new Error('Unexpected snapshot');
      });

      const blocked = await run(pr, { locale: 'zh-CN' });
      expect(read.mock.calls).toEqual([[targetRequest]]);
      expect(blocked.summary).toMatchObject({
        canProceed: false,
        policyFailures: 1,
        engineFailures: 0,
      });
      expect(blocked.consoleText).toContain('阻断');
      expect(blocked.markdown).toContain('JANUS-REPO-001');

      const allowed = await run({ ...pr, target: updated });
      expect(read.mock.calls).toEqual([[targetRequest], [{ ...targetRequest, sha: updated.sha }]]);
      expect(allowed.summary).toMatchObject({ canProceed: true, counts: { passed: 1 } });
      expect(allowed.consoleText).toContain('ALLOW');
    },
  );

  it.each([
    { text: 'version: 1\nversion: 1', error: JANUS_ERRORS.invalidYaml },
    { text: 'version: 1\nunknown: true', error: JANUS_ERRORS.invalidConfigFile },
    { text: 'version: 2', error: JANUS_ERRORS.unsupportedConfigVersion },
    { text: 'version: 1\nbranches: { production: develop }', error: JANUS_ERRORS.branchConflict },
    {
      text: 'version: 1\npreset: Minimal\nchecks: { branchName: false, pullRequestSource: false }',
      error: JANUS_ERRORS.noEnabledChecks,
    },
  ])(
    'stops before evaluation on $error.code without retrying the PR file',
    async ({ text, error }) => {
      const { read, evaluate, run } = pipeline();
      read
        .mockResolvedValueOnce({ kind: 'found', text })
        .mockResolvedValue({ kind: 'found', text: relaxedFile });
      await expect(run(event)).rejects.toMatchObject(error);
      expect(read.mock.calls).toEqual([[targetRequest]]);
      expect(evaluate).not.toHaveBeenCalled();
    },
  );

  it('does not treat a failed read as an absent file', async () => {
    const { read, evaluate, run } = pipeline();
    read.mockRejectedValue(new Error('Read failed'));
    await expect(run(event)).rejects.toMatchObject(JANUS_ERRORS.configReadFailed);
    expect(read.mock.calls).toEqual([[targetRequest]]);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('rejects a policy override alongside an authorized locale', async () => {
    const { read, evaluate, run } = pipeline();
    read.mockResolvedValue({ kind: 'found', text: protectedFile });
    const inputs = { locale: 'zh-CN', checks: { files: false } } as const;
    await expect(run(event, inputs)).rejects.toMatchObject(JANUS_ERRORS.invalidConfigInputs);
    expect(evaluate).not.toHaveBeenCalled();
  });
});
