import {
  aggregateResults,
  JANUS_ERRORS,
  type JanusFacts,
  type ResultSummary,
  type RuleResult,
} from '@janus/core';

import { formatDiagnostic, messages, type ReportLocale } from './messages.js';

export { formatDiagnostic, type ReportLocale } from './messages.js';

export interface Reports {
  readonly summary: ResultSummary;
  readonly consoleText: string;
  readonly markdown: string;
}

const factNames = [
  'commits',
  'files',
  'tree',
  'versions',
  'requiredChecks',
  'checkResults',
] as const satisfies readonly (keyof JanusFacts)[];

/** Only render validated identifiers and fixed text. Rule payloads may contain private input. */
function detail(result: RuleResult, locale: ReportLocale): string {
  const text = messages[locale];
  if (result.error) {
    const missing = result.missingFacts;
    if (result.error.code === JANUS_ERRORS.missingFacts.code && Array.isArray(missing)) {
      const names = factNames.filter((key) => missing.includes(key)).map((key) => text.facts[key]);
      if (names.length) return text.missing(names);
    }
    return formatDiagnostic(result.error.code, locale);
  }
  if (result.id === 'JANUS-BRANCH-001') {
    if (result.status === 'skipped' && result.reason === 'branchName.disabled') {
      return text.branchNameDisabled;
    }
    if (result.status === 'failed') {
      if (result.reason === 'branchName.invalid') return text.branchNameInvalid;
      if (result.reason === 'branchName.tooLong') return text.branchNameTooLong;
    }
  }
  if (result.id === 'JANUS-BRANCH-002') {
    if (result.status === 'skipped' && result.reason === 'pullRequestSource.disabled') {
      return text.sourceDisabled;
    }
    if (result.status === 'failed') {
      switch (result.reason) {
        case 'pullRequestSource.identity':
          return formatDiagnostic(JANUS_ERRORS.invalidRepositoryId.code, locale);
        case 'pullRequestSource.target':
          return text.sourceTarget;
        case 'pullRequestSource.fork':
          return text.sourceFork;
        case 'pullRequestSource.production':
          return text.sourceProduction;
        case 'pullRequestSource.integration':
          return text.sourceIntegration;
      }
    }
  }
  if (result.id === 'JANUS-PR-001') {
    if (result.status === 'skipped' && result.reason === 'pullRequestTitle.disabled') {
      return text.titleDisabled;
    }
    if (result.status === 'failed') {
      switch (result.reason) {
        case 'pullRequestTitle.invalid':
          return text.titleInvalid;
        case 'pullRequestTitle.type':
          return text.titleType;
        case 'pullRequestTitle.tooLong':
          return text.titleTooLong;
      }
    }
  }
  if (result.id === 'JANUS-COMMIT-001') {
    if (result.status === 'failed' && result.reason === 'commitMessage.invalidData') {
      return text.commitInvalidData;
    }
    if (
      (result.status === 'warning' || result.status === 'failed') &&
      result.reason === 'commitMessage.invalid'
    ) {
      return result.status === 'warning' ? text.commitWarning : text.commitFailed;
    }
  }
  if (
    (result.id === 'JANUS-VERSION-001' || result.id === 'JANUS-TAG-001') &&
    result.status === 'failed'
  ) {
    switch (result.reason) {
      case 'version.prefix':
        return text.versionPrefix;
      case 'version.invalid':
        return text.versionInvalid;
      case 'version.mismatch':
        return text.versionMismatch;
    }
  }
  if (result.id === 'JANUS-TAG-001' && result.status === 'failed') {
    switch (result.reason) {
      case 'tag.annotation':
        return text.tagAnnotation;
      case 'tag.production':
        return text.tagProduction;
      case 'tag.prerelease':
        return text.tagPrerelease;
      case 'tag.invalidSha':
        return text.tagInvalidSha;
      case 'tag.commit':
        return text.tagCommit;
    }
  }
  if (result.id === 'JANUS-VERSION-001' && result.status === 'failed') {
    switch (result.reason) {
      case 'version.history':
        return text.versionHistory;
      case 'version.duplicate':
        return text.versionDuplicate;
      case 'version.regression':
        return text.versionRegression;
    }
  }
  if (result.status === 'failed' && result.id.startsWith('JANUS-REPO-')) {
    switch (result.reason) {
      case 'files.invalidData':
        return text.invalidFileData;
      case 'files.sensitive':
        return text.sensitiveFile;
      case 'files.conflict':
        return text.conflictMarkers;
      case 'files.collision':
        return text.pathCollision;
      case 'files.placeholder':
        return text.invalidPlaceholder;
      case 'files.released':
        return text.releasedPlaceholder;
    }
  }
  if (result.status === 'failed' && result.id.startsWith('JANUS-RELEASE-')) {
    switch (result.reason) {
      case 'release.tree':
        return text.releaseTree;
      case 'release.placeholder':
        return text.releasePlaceholder;
      case 'release.changelog':
        return text.releaseChangelog;
      case 'release.license':
        return text.releaseLicense;
      case 'release.workflow':
        return text.releaseWorkflow;
      case 'release.checks':
        return text.releaseChecks;
      case 'release.commit':
        return text.releaseCommit;
      case 'release.unsuccessful':
        return text.releaseUnsuccessful;
      case 'release.missing':
        return text.releaseMissing;
      case 'release.incomplete':
        return text.releaseIncomplete;
    }
  }
  if (result.status === 'skipped') {
    if (result.reason === 'executor.disabled') return text.disabled;
    return result.reason === 'executor.eventNotApplicable' ? text.eventSkipped : text.ruleSkipped;
  }
  return text[result.status];
}

/** Build both reports from the same complete execution, without writing to any output stream. */
export function renderReports(
  results: readonly RuleResult[],
  locale: ReportLocale = 'en',
): Reports {
  const language = locale === 'zh-CN' ? 'zh-CN' : 'en';
  const text = messages[language];
  const summary = aggregateResults(results);
  const { status, canProceed } = summary;
  const headline = `Janus | ${canProceed ? text.allow : text.block} | ${text.states[status]}`;
  const totals = text.totals(summary);
  const failures = text.failures(summary);
  const lines = [headline, totals, failures];
  const markdown = [`## ${headline}`, '', totals, '', failures];
  if (status === 'skipped') {
    const notice = text.noneRan;
    lines.push(notice);
    markdown.push('', notice);
  }
  lines.push('');
  markdown.push('', `| ${text.columns.join(' | ')} |`, '| --- | --- | --- | --- |');

  for (const result of results) {
    const { id, error } = result;
    const state = text.states[result.status];
    const message = detail(result, language);
    const code = error ? ` [${error.code}]` : '';
    lines.push(`[${state.toUpperCase()}] ${id}${code} - ${message}`);
    markdown.push(
      `| \`${id}\` | ${state} | ${error ? '`' + error.code + '`' : '—'} | ${message} |`,
    );
  }

  return Object.freeze({
    summary,
    consoleText: lines.join('\n') + '\n',
    markdown: markdown.join('\n') + '\n',
  });
}
