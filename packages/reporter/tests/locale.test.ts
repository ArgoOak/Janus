import { JANUS_ERRORS, JanusError, type JanusErrorCode, type RuleResult } from '@janus/core';
import { describe, expect, it } from 'vitest';
import { formatDiagnostic, renderReports, type ReportLocale } from '../src/index.js';

const passed: RuleResult = { id: 'JANUS-PR-001', status: 'passed' };
const warning: RuleResult = { id: 'JANUS-PR-002', status: 'warning', reason: 'title.length' };
const skipped: RuleResult = {
  id: 'JANUS-TAG-001',
  status: 'skipped',
  reason: 'executor.eventNotApplicable',
};
const missing: RuleResult = {
  id: 'JANUS-REPO-001',
  status: 'failed',
  reason: 'executor.missingFacts',
  error: JANUS_ERRORS.missingFacts,
  missingFacts: ['versions', 'files', 'commits'],
};

describe('localized diagnostics', () => {
  it.each(Object.values(JANUS_ERRORS))('provides both languages for $code', ({ code }) => {
    const en = formatDiagnostic(code);
    const zh = formatDiagnostic(code, 'zh-CN');
    expect(en).toBe(formatDiagnostic(code, 'en'));
    expect(en).toMatch(/[a-z]/i);
    expect(en).not.toContain('Unknown error code');
    expect(zh).toMatch(/\p{Script=Han}/u);
    expect(zh).not.toContain('错误编号未知');
    expect(zh).not.toBe(en);
  });

  it('localizes a validation failure without including its message', () => {
    const error = new JanusError(JANUS_ERRORS.unknownRule, 'private text');
    expect(formatDiagnostic(error.code, 'zh-CN')).toBe(
      '清单引用了未注册的规则，请核对规则编号和注册表。',
    );
  });

  it('never looks up inherited properties or prints an unrecognized code', () => {
    for (const code of ['constructor', '__proto__', 'private\n::error::input', null]) {
      expect(formatDiagnostic(code as JanusErrorCode)).toBe(
        'Unknown error code. Check the diagnostic catalog.',
      );
      expect(formatDiagnostic(code as JanusErrorCode, 'zh-CN')).toBe(
        '错误编号未知，请核对诊断目录。',
      );
    }
  });
});

describe('report locale', () => {
  it('retains English defaults and falls back to English for unsupported runtime locales', () => {
    const results = [passed, warning, skipped, missing];
    const expected = renderReports(results, 'en');
    expect(renderReports(results)).toEqual(expected);
    expect(renderReports(results, 'constructor' as ReportLocale)).toEqual(expected);
    expect(formatDiagnostic(JANUS_ERRORS.exception.code, 'unsupported' as ReportLocale)).toBe(
      formatDiagnostic(JANUS_ERRORS.exception.code),
    );
  });

  it('preserves the summary, order and identifiers across both languages and formats', () => {
    const results: RuleResult[] = [
      passed,
      warning,
      skipped,
      missing,
      { id: 'JANUS-BRANCH-002', status: 'failed', reason: 'branch.source' },
    ];
    const en = renderReports(results);
    const zh = renderReports(results, 'zh-CN');
    expect(zh.summary).toEqual(en.summary);
    expect(zh.summary.canProceed).toBe(false);
    expect(zh.markdown).toContain('| 规则 | 状态 | 错误编号 | 详情 |');
    for (const field of ['markdown', 'consoleText'] as const) {
      const ids = /JANUS-[A-Z-]+-\d{3}/g;
      expect(zh[field].match(ids)).toEqual(en[field].match(ids));
      expect(zh[field]).toContain('Janus | 阻断 | 失败');
      expect(zh[field]).toContain('共 5 项，通过 1 项，警告 1 项，失败 2 项，跳过 1 项');
      expect(zh[field]).toContain('策略违规 1 项 | 引擎故障 1 项');
      expect(zh[field]).toContain('请补齐提交记录、文件清单、版本列表后重试。');
      expect(zh[field]).toContain('这条规则不适用于当前事件。');
    }
  });

  it.each([
    { result: passed, expected: '放行 | 通过', allow: true },
    { result: warning, expected: '放行 | 警告', allow: true },
    { result: skipped, expected: '阻断 | 跳过', allow: false },
    { result: missing, expected: '阻断 | 失败', allow: false },
  ])('displays $expected while keeping the gate decision', ({ result, expected, allow }) => {
    const report = renderReports([result], 'zh-CN');
    expect(report.summary.canProceed).toBe(allow);
    expect(report.consoleText).toContain(expected);
    expect(report.markdown).toContain(expected);
  });

  it('explains all-skipped runs without echoing arbitrary diagnostic text', () => {
    const payload = 'private\n::error::injected | <script> \u001b[31m';
    const skippedReport = renderReports([{ ...skipped, reason: payload }], 'zh-CN');
    expect(skippedReport.markdown).toContain('没有规则实际执行');
    const report = renderReports(
      [
        {
          id: 'JANUS-PR-003',
          status: 'failed',
          reason: payload,
          actual: payload,
          suggestion: payload,
          expected: payload,
        },
        { ...missing, missingFacts: [payload] as unknown as ['files'] },
      ],
      'zh-CN',
    );
    expect(report.markdown).toContain('请补齐规则所需的数据后重试。');
    for (const output of [skippedReport, report]) {
      expect(output.consoleText + output.markdown).not.toMatch(/private|::error::|<script>/);
    }
  });
});
