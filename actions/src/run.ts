import { appendFileSync, readFileSync } from 'node:fs';
import { executeRules, JanusError, RuleRegistry, type JanusFacts } from '@janus/core';
import { readGitHubInput, type GitHubContext, type RequiredCheck } from '@janus/github';
import { formatDiagnostic, renderReports, type ReportLocale } from '@janus/reporter';
import {
  branchNameRule,
  pullRequestSourceRule,
  pullRequestTitleRule,
  commitMessageRule,
  versionRule,
  tagRule,
  fileRules,
  checkRelease,
} from '@janus/rules';

const groups = {
  'branch-name': [branchNameRule],
  'pull-request-source': [pullRequestSourceRule],
  'pull-request-title': [pullRequestTitleRule],
  'commit-message': [commitMessageRule],
  version: [versionRule],
  tag: [tagRule],
  files: fileRules,
} as const;
type ActionName = keyof typeof groups | 'release';

function required(key: string): string {
  const value = process.env[key];
  if (!value?.trim()) throw new Error('Missing runner input.');
  return value;
}

function checks(): RequiredCheck[] {
  const items: unknown = JSON.parse(required('INPUT_REQUIRED_CHECKS'));
  if (!Array.isArray(items) || !items.length) throw new Error('Expected checks.');
  return items.map((item: unknown) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !('name' in item) ||
      typeof item.name !== 'string' ||
      !('appId' in item) ||
      typeof item.appId !== 'string' ||
      !/^[1-9][0-9]*$/.test(item.appId)
    )
      throw new Error('Invalid check.');
    return { name: item.name, appId: item.appId };
  });
}

function context(name: ActionName): GitHubContext {
  const repository = {
    id: required('GITHUB_REPOSITORY_ID'),
    fullName: required('GITHUB_REPOSITORY'),
  };
  const eventName = required('GITHUB_EVENT_NAME');
  const payload: unknown = JSON.parse(readFileSync(required('GITHUB_EVENT_PATH'), 'utf8'));
  const facts: readonly (keyof JanusFacts)[] =
    name === 'release'
      ? ['tree', 'versions', 'requiredChecks', 'checkResults']
      : [...new Set(groups[name].flatMap((rule) => rule.requires ?? []))];
  if (eventName === 'pull_request' && name !== 'release')
    return { repository, eventName, payload, facts };
  if (eventName !== 'push' && eventName !== 'release') throw new Error('Unsupported event.');
  const target = {
    repository,
    name: required('INPUT_TARGET_BRANCH'),
    sha: required('INPUT_TARGET_SHA'),
  };
  return {
    repository,
    eventName,
    payload,
    target,
    facts,
    ...(name === 'release' ? { requiredChecks: checks() } : {}),
  };
}

function publish(status: string, canProceed: boolean, markdown: string) {
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, markdown + '\n');
  appendFileSync(
    required('GITHUB_OUTPUT'),
    'status=' + status + '\ncan_proceed=' + String(canProceed) + '\n',
  );
  if (!canProceed) process.exitCode = 1;
}

/** Inputs and exceptions may contain credentials. Render only trusted summaries. */
export async function run(name: ActionName): Promise<void> {
  const override = process.env.INPUT_LOCALE;
  let locale: ReportLocale = override === 'zh-CN' ? 'zh-CN' : 'en';
  try {
    if (override && override !== 'en' && override !== 'zh-CN')
      throw new Error('Unsupported locale.');
    const input = await readGitHubInput(context(name), required('INPUT_TOKEN'));
    if (!override) locale = input.config.locale;
    const results =
      name === 'release'
        ? checkRelease(input)
        : executeRules(new RuleRegistry(groups[name]), input);
    const report = renderReports(results, locale);
    process.stdout.write(report.consoleText);
    publish(report.summary.status, report.summary.canProceed, report.markdown);
  } catch (error) {
    process.exitCode = 1;
    const message =
      error instanceof JanusError
        ? error.code + ' ' + formatDiagnostic(error.code, locale)
        : locale === 'zh-CN'
          ? '请核对事件、必填输入和运行器文件。'
          : 'Check the event, required inputs and runner files.';
    process.stderr.write('Janus | ' + message + '\n');
    try {
      publish('failed', false, '## Janus\n\n' + message + '\n');
    } catch {
      /* The runner output file itself may be unavailable. */
    }
  }
}
