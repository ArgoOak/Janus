import {
  JANUS_ERRORS,
  type JanusErrorCode,
  type JanusFacts,
  type ResultSummary,
} from '@janus/core';

export type ReportLocale = 'en' | 'zh-CN';

const diagnostics = {
  [JANUS_ERRORS.invalidConfig.code]: {
    en: 'Provide a resolved configuration object before running rules.',
    'zh-CN': '配置对象无效。请先解析配置，再执行规则。',
  },
  [JANUS_ERRORS.invalidSelection.code]: {
    en: 'Select at least one rule or omit the list to run all rules.',
    'zh-CN': '请至少选择一条规则，或省略清单以执行全部规则。',
  },
  [JANUS_ERRORS.duplicateSelection.code]: {
    en: 'Remove duplicate IDs from the enabled rule list.',
    'zh-CN': '启用清单中有重复的规则编号，请删除重复项。',
  },
  [JANUS_ERRORS.unknownRule.code]: {
    en: 'Check the selected rule IDs against the registry.',
    'zh-CN': '清单引用了未注册的规则，请核对规则编号和注册表。',
  },
  [JANUS_ERRORS.invalidYaml.code]: {
    en: 'Use one valid YAML 1.2 document without duplicate keys, anchors, aliases, merge keys or explicit tags.',
    'zh-CN': '请使用单份 YAML 1.2 文档，移除重复键、锚点、别名、合并键和显式标签。',
  },
  [JANUS_ERRORS.configTooLarge.code]: {
    en: 'Reduce the UTF-8 configuration file to at most 64 KiB.',
    'zh-CN': '请将 UTF-8 配置文件缩减至 64 KiB 以内。',
  },
  [JANUS_ERRORS.invalidConfigFile.code]: {
    en: 'Check the configuration version, field names and values against the Janus schema.',
    'zh-CN': '请按 Janus 配置契约核对版本号、字段名和字段值。',
  },
  [JANUS_ERRORS.configReadFailed.code]: {
    en: 'Verify the target repository ID, commit SHA and read access to .github/janus.yml.',
    'zh-CN': '请核对目标仓库 ID、提交 SHA 和 .github/janus.yml 的读取权限。',
  },
  [JANUS_ERRORS.invalidConfigInputs.code]: {
    en: 'Only the report locale may be supplied by the caller. Use en or zh-CN.',
    'zh-CN': '调用方只能指定报告语言 locale，请使用 en 或 zh-CN。',
  },
  [JANUS_ERRORS.invalidBranchName.code]: {
    en: 'Use short Git branch names for branches.production and branches.integration, without refs/.',
    'zh-CN':
      '请为 branches.production 和 branches.integration 填写有效的 Git 分支短名，省略 refs/ 前缀。',
  },
  [JANUS_ERRORS.invalidTaskType.code]: {
    en: 'Use lowercase letters, digits and single internal hyphens in branches.taskTypes. Leave release, hotfix and spike out.',
    'zh-CN':
      'branches.taskTypes 仅使用小写字母、数字和单个内连字符，移除保留类型 release、hotfix 和 spike。',
  },
  [JANUS_ERRORS.branchConflict.code]: {
    en: 'Choose distinct production and integration branches that do not overlap each other or short-lived branch prefixes.',
    'zh-CN': '请区分生产分支与整合分支，避免两者同名、互为路径前缀或占用短期分支前缀。',
  },
  [JANUS_ERRORS.branchLimitConflict.code]: {
    en: 'Increase branches.maxLength to fit both long-lived names and a minimal name for every short-lived branch type.',
    'zh-CN': '请增大 branches.maxLength，使其能容纳两个长期分支名及各类短期分支的最短名称。',
  },
  [JANUS_ERRORS.invalidMessageType.code]: {
    en: 'Use lowercase letters, digits and single internal hyphens for each entry in messages.types.',
    'zh-CN': 'messages.types 中的类型仅使用小写字母、数字和单个内连字符。',
  },
  [JANUS_ERRORS.titleLimitConflict.code]: {
    en: 'Increase messages.titleMaxLength to fit each allowed type, the separator and a one-character subject.',
    'zh-CN': '请增大 messages.titleMaxLength，使每种允许的类型都能容纳分隔符及至少一个正文字符。',
  },
  [JANUS_ERRORS.invalidSensitivePath.code]: {
    en: 'Use repository-relative paths in files.sensitivePaths with forward slashes and no empty, dot or parent segments.',
    'zh-CN':
      'files.sensitivePaths 须使用仓库相对路径和正斜杠，移除空路径段、当前目录和上级目录段。',
  },
  [JANUS_ERRORS.invalidTagPrefix.code]: {
    en: 'Choose a tags.prefix that forms a valid short Git tag when followed by a version such as 1.0.0.',
    'zh-CN': '请调整 tags.prefix，使其拼接 1.0.0 等版本号后成为有效的 Git 标签短名。',
  },
  [JANUS_ERRORS.noEnabledChecks.code]: {
    en: 'Enable at least one check group in the resolved policy.',
    'zh-CN': '请在合并后的配置中至少启用一组检查。',
  },
  [JANUS_ERRORS.unsupportedConfigVersion.code]: {
    en: 'This Janus build supports configuration version 1 only. Use a compatible build or review the file against the v1 schema before changing its version.',
    'zh-CN':
      '当前 Janus 仅支持配置版本 1。请使用兼容的 Janus 版本，或按 v1 契约核对文件后再修改版本号。',
  },
  [JANUS_ERRORS.invalidRepositoryId.code]: {
    en: 'Use positive decimal repository IDs without leading zeros.',
    'zh-CN': '请将仓库 ID 写成不带前导零的十进制正整数字符串。',
  },
  [JANUS_ERRORS.invalidEvent.code]: {
    en: 'Use a supported event kind (pull_request, branch, tag or release).',
    'zh-CN': '请使用支持的事件类型（pull_request、branch、tag 或 release）。',
  },
  [JANUS_ERRORS.missingFacts.code]: {
    en: 'Collect all required data and retry.',
    'zh-CN': '请补齐规则所需的数据后重试。',
  },
  [JANUS_ERRORS.githubSnapshot.code]: {
    en: 'Verify the GitHub event, pinned repository and commits, read permissions and response completeness. Retry with a fresh snapshot.',
    'zh-CN': '请核对 GitHub 事件、固定的仓库与提交、读取权限和响应完整性，重新获取快照后再试。',
  },
  [JANUS_ERRORS.invalidResults.code]: {
    en: 'Provide a complete, non-empty list of valid rule results.',
    'zh-CN': '结果为空或格式无效，请传入一次执行的完整结果。',
  },
  [JANUS_ERRORS.duplicateResult.code]: {
    en: 'Include only one result per rule ID.',
    'zh-CN': '同一规则编号出现了多次，请为每条规则只保留一份结果。',
  },
  [JANUS_ERRORS.invalidDefinition.code]: {
    en: 'Check each rule definition for a name and an evaluation function.',
    'zh-CN': '规则定义无效，请检查规则名称和判断函数。',
  },
  [JANUS_ERRORS.invalidRuleId.code]: {
    en: 'Use a known category and three digits, for example JANUS-PR-001.',
    'zh-CN': '规则编号应使用已知分类和三位数字，例如 JANUS-PR-001。',
  },
  [JANUS_ERRORS.duplicateRuleId.code]: {
    en: 'Assign a unique ID to each registered rule.',
    'zh-CN': '规则编号重复，请为每条注册规则分配唯一编号。',
  },
  [JANUS_ERRORS.invalidEvents.code]: {
    en: 'Declare at least one supported event and remove duplicates.',
    'zh-CN': '请至少声明一种支持的事件，并删除重复项。',
  },
  [JANUS_ERRORS.invalidRequirements.code]: {
    en: 'Use only commits, files, tree and versions as requirements, each at most once.',
    'zh-CN': '依赖项仅支持 commits、files、tree 和 versions，每项最多声明一次。',
  },
  [JANUS_ERRORS.emptyRegistry.code]: {
    en: 'Register at least one rule before execution.',
    'zh-CN': '注册表为空，请先注册至少一条规则。',
  },
  [JANUS_ERRORS.invalidDecision.code]: {
    en: 'Check that the rule returns a valid synchronous decision.',
    'zh-CN': '规则返回值无效，请检查判断函数是否同步返回有效结果。',
  },
  [JANUS_ERRORS.exception.code]: {
    en: 'The rule threw an exception. Review its implementation.',
    'zh-CN': '规则执行时抛出异常，请检查规则实现。',
  },
} satisfies Record<JanusErrorCode, Record<ReportLocale, string>>;

/** Resolve a trusted message without echoing raw errors or unknown codes. */
export function formatDiagnostic(code: JanusErrorCode, locale: ReportLocale = 'en'): string {
  const language = locale === 'zh-CN' ? 'zh-CN' : 'en';
  if (typeof code !== 'string' || !Object.hasOwn(diagnostics, code)) {
    return language === 'zh-CN'
      ? '错误编号未知，请核对诊断目录。'
      : 'Unknown error code. Check the diagnostic catalog.';
  }
  return diagnostics[code][language];
}

interface Messages {
  readonly allow: string;
  readonly block: string;
  readonly states: Record<ResultSummary['status'], string>;
  readonly totals: (summary: ResultSummary) => string;
  readonly failures: (summary: ResultSummary) => string;
  readonly noneRan: string;
  readonly columns: readonly [string, string, string, string];
  readonly facts: Record<keyof JanusFacts, string>;
  readonly missing: (names: string[]) => string;
  readonly passed: string;
  readonly warning: string;
  readonly failed: string;
  readonly branchNameDisabled: string;
  readonly branchNameInvalid: string;
  readonly branchNameTooLong: string;
  readonly sourceDisabled: string;
  readonly sourceTarget: string;
  readonly sourceFork: string;
  readonly sourceProduction: string;
  readonly sourceIntegration: string;
  readonly titleDisabled: string;
  readonly titleInvalid: string;
  readonly titleType: string;
  readonly titleTooLong: string;
  readonly commitWarning: string;
  readonly commitFailed: string;
  readonly commitInvalidData: string;
  readonly versionPrefix: string;
  readonly versionInvalid: string;
  readonly versionMismatch: string;
  readonly versionHistory: string;
  readonly versionDuplicate: string;
  readonly versionRegression: string;
  readonly tagAnnotation: string;
  readonly tagProduction: string;
  readonly tagPrerelease: string;
  readonly tagInvalidSha: string;
  readonly tagCommit: string;
  readonly releaseTree: string;
  readonly releasePlaceholder: string;
  readonly releaseChangelog: string;
  readonly releaseLicense: string;
  readonly releaseWorkflow: string;
  readonly releaseChecks: string;
  readonly releaseCommit: string;
  readonly releaseUnsuccessful: string;
  readonly releaseMissing: string;
  readonly releaseIncomplete: string;
  readonly disabled: string;
  readonly invalidFileData: string;
  readonly sensitiveFile: string;
  readonly conflictMarkers: string;
  readonly pathCollision: string;
  readonly invalidPlaceholder: string;
  readonly releasedPlaceholder: string;
  readonly eventSkipped: string;
  readonly ruleSkipped: string;
}

export const messages: Record<ReportLocale, Messages> = {
  en: {
    allow: 'ALLOW',
    block: 'BLOCK',
    states: { passed: 'passed', warning: 'warning', failed: 'failed', skipped: 'skipped' },
    totals: ({ total, counts }) =>
      `${total} total, ${counts.passed} passed, ${counts.warning} warning${counts.warning === 1 ? '' : 's'}, ${counts.failed} failed, ${counts.skipped} skipped`,
    failures: ({ policyFailures, engineFailures }) =>
      `Policy failures: ${policyFailures} | Engine failures: ${engineFailures}`,
    noneRan: 'No rule ran. Check the event and rule selection.',
    columns: ['Rule', 'Status', 'Error', 'Details'],
    facts: {
      commits: 'commits',
      files: 'files',
      tree: 'candidate file tree',
      versions: 'versions',
      requiredChecks: 'required check names',
      checkResults: 'check results',
    },
    missing: (names) => `Collect the missing data (${names.join(', ')}) and retry.`,
    passed: 'Passed',
    warning: 'Review this rule before proceeding.',
    failed: 'Resolve the policy violation and retry.',
    branchNameDisabled: 'Branch name checks are disabled in the target configuration.',
    branchNameInvalid:
      'Use a configured long-lived branch, type/task-name (allowed type or spike, lowercase ASCII letters, digits and single internal hyphens), or release/X.Y.Z or hotfix/X.Y.Z without leading zeros.',
    branchNameTooLong:
      'Shorten the full branch name, including its prefix and slash, to fit branches.maxLength.',
    sourceDisabled: 'Pull request source checks are disabled in the target configuration.',
    sourceTarget: 'Target the configured production or integration branch.',
    sourceFork:
      'From a fork, use an allowed task branch and target the upstream integration branch.',
    sourceProduction:
      'Only release/X.Y.Z or hotfix/X.Y.Z from the same repository may target production.',
    sourceIntegration:
      'Use a task branch for integration. Only the upstream production, release and hotfix branches may sync back.',
    titleDisabled: 'Pull request title checks are disabled in the target configuration.',
    titleInvalid:
      'Use a single line such as type(scope)!: description. Scope and ! are optional. Use one space after the colon and remove surrounding whitespace.',
    titleType: 'Choose a PR title type listed in messages.types in the target configuration.',
    titleTooLong:
      'Shorten the full PR title, including its prefix, to fit messages.titleMaxLength.',
    commitWarning:
      'Relaxed mode reports a warning for this check. Review commit first lines for the type(scope)!: description format and allowed types in messages.types.',
    commitFailed:
      'Strict mode requires every commit to start with type(scope)!: description using a type in messages.types. Scope and ! are optional.',
    commitInvalidData:
      'Collect the complete commit list with a message string for every entry and retry.',
    versionPrefix: 'Use the configured tags.prefix followed by a version in the short tag name.',
    versionInvalid:
      'Use X.Y.Z with optional -alpha.N, -beta.N or -rc.N. Start N at 1 and omit leading zeros and build metadata.',
    versionMismatch: 'Set the release version to the tag version without its configured prefix.',
    versionHistory:
      'Collect all previous versions without tag prefixes, including prereleases. Check each version format.',
    versionDuplicate: 'This version already exists. Choose an unused version on the release line.',
    versionRegression:
      'Choose a higher patch, stage or sequence on this major.minor line. Stages advance from alpha to beta to rc to stable.',
    tagAnnotation: 'Use an annotated tag and verify its object type before resolving the commit.',
    tagProduction:
      'Verify the stable tag against the pinned release commit on branches.production.',
    tagPrerelease:
      'Verify the prerelease tag against release/X.Y.Z for the same version without the prerelease suffix.',
    tagInvalidSha:
      'Provide complete nonzero 40- or 64-digit hexadecimal commit IDs for both the target and the resolved tag.',
    tagCommit:
      'The resolved tag commit differs from the trusted target. Check the pinned commit and the tag resolution before publishing.',
    releaseTree: 'Provide a complete candidate tree with unique, valid repository paths.',
    releasePlaceholder:
      'Remove every .gitkeep from the release tree, including for the first prerelease.',
    releaseChangelog:
      'Include a nonempty CHANGELOG.md at the repository root and verify its byte size.',
    releaseLicense: 'Include a nonempty LICENSE at the repository root and verify its byte size.',
    releaseWorkflow: 'Verify a nonempty .yml or .yaml file directly under .github/workflows.',
    releaseChecks:
      'Use a nonempty trusted list of unique check names and one matching result per name.',
    releaseCommit: 'Collect required check results for the exact pinned release commit.',
    releaseUnsuccessful: 'Every required check must finish successfully before release.',
    releaseMissing: 'Collect the missing required check results before release.',
    releaseIncomplete: 'Enable and pass the version, tag and release checks before proceeding.',
    disabled: 'This check is disabled in the target configuration.',
    invalidFileData:
      'Collect valid repository paths, complete changed text and the matching candidate tree with placeholder byte sizes.',
    sensitiveFile:
      'Remove sensitive files from the change. Check files.sensitivePaths and both sides of renames.',
    conflictMarkers: 'Resolve merge conflict markers in the changed text before merging.',
    pathCollision:
      'Use consistent casing and unique names for files and directories in the candidate tree.',
    invalidPlaceholder: 'Keep a zero-byte .gitkeep only in an otherwise empty subdirectory.',
    releasedPlaceholder:
      'Remove all .gitkeep files before the first release and keep them out of later changes.',
    eventSkipped: 'This rule does not apply to the event.',
    ruleSkipped: 'The rule reported that it does not apply.',
  },
  'zh-CN': {
    allow: '放行',
    block: '阻断',
    states: { passed: '通过', warning: '警告', failed: '失败', skipped: '跳过' },
    totals: ({ total, counts }) =>
      `共 ${total} 项，通过 ${counts.passed} 项，警告 ${counts.warning} 项，失败 ${counts.failed} 项，跳过 ${counts.skipped} 项`,
    failures: ({ policyFailures, engineFailures }) =>
      `策略违规 ${policyFailures} 项 | 引擎故障 ${engineFailures} 项`,
    noneRan: '没有规则实际执行，请检查事件类型和启用的规则清单。',
    columns: ['规则', '状态', '错误编号', '详情'],
    facts: {
      commits: '提交记录',
      files: '文件清单',
      tree: '候选文件树',
      versions: '版本列表',
      requiredChecks: '必需检查清单',
      checkResults: '检查结果',
    },
    missing: (names) => `请补齐${names.join('、')}后重试。`,
    passed: '检查通过。',
    warning: '请在继续前复核这条规则。',
    failed: '请修正违反规则的内容后重试。',
    branchNameDisabled: '目标配置已关闭分支名称检查。',
    branchNameInvalid:
      '请使用已配置的长期分支名，或用允许的类型或 spike 加斜杠和任务名。任务名只用小写英文字母、数字和单个内连字符。release/X.Y.Z 和 hotfix/X.Y.Z 的版本段不能有前导零。',
    branchNameTooLong: '请缩短分支全名，类型和斜杠也计入 branches.maxLength。',
    sourceDisabled: '目标配置已关闭 PR 来源检查。',
    sourceTarget: '请将 PR 目标改为配置中的生产分支或整合分支。',
    sourceFork: '请在 Fork 中创建允许的普通任务分支，向上游整合分支提交 PR。',
    sourceProduction: '生产分支仅接收同仓库的 release/X.Y.Z 或 hotfix/X.Y.Z。',
    sourceIntegration:
      '请从普通任务分支向整合分支提交 PR。只有同仓库的生产、发布和热修复分支可以同步回整合分支。',
    titleDisabled: '目标配置已关闭 PR 标题检查。',
    titleInvalid:
      '请使用单行标题，如 type(scope)!: 描述。范围和 ! 可省略。英文冒号后加一个空格，范围和描述首尾不留空白。',
    titleType: '请使用目标配置 messages.types 中允许的 PR 标题类型。',
    titleTooLong: '请按 messages.titleMaxLength 缩短 PR 标题，前缀也计入总长度。',
    commitWarning:
      'Relaxed 模式下本项仅警告。请检查各提交首行是否符合 type(scope)!: 描述，并使用 messages.types 中的类型。',
    commitFailed:
      'Strict 模式要求每条提交首行均符合 type(scope)!: 描述，类型须在 messages.types 中。范围和 ! 可省略。',
    commitInvalidData: '请重新获取完整提交清单，确保每条提交的 message 都是字符串。',
    versionPrefix: '请使用标签短名，先写配置中的 tags.prefix，再写版本号。',
    versionInvalid:
      '请使用 X.Y.Z，可附加 -alpha.N、-beta.N 或 -rc.N。序号从 1 开始，各段不加前导零，不附加构建信息。',
    versionMismatch: '请将发布版本设为去掉配置前缀后的标签版本。',
    versionHistory: '请提供完整的历史版本列表，包含预发布，移除标签前缀并核对各项格式。',
    versionDuplicate: '该版本已存在，请在当前版本线上选择未使用的新版本。',
    versionRegression:
      '请在同一主次版本线上提高补丁号、阶段或序号。阶段顺序为 alpha、beta、rc、正式版。',
    tagAnnotation: '请使用附注标签，解析提交前先核实标签对象类型。',
    tagProduction: '请使用 branches.production 指定的生产分支及其已核定的发布提交核对正式标签。',
    tagPrerelease: '请使用同版本的 release/X.Y.Z 分支核对预发布标签，分支名不带预发布后缀。',
    tagInvalidSha:
      '请为可信目标和解引用后的标签提供完整的提交 ID，使用 40 或 64 位十六进制，不能全为零。',
    tagCommit: '标签指向的提交与可信目标不一致。发布前请核对固定的目标提交和标签解引用结果。',
    releaseTree: '请提供完整的候选文件树，检查路径是否合法、是否重复。',
    releasePlaceholder: '请从候选文件树中移除全部 .gitkeep，首次预发布也要清理。',
    releaseChangelog: '请在仓库根目录提供非空的 CHANGELOG.md 并确认字节数。',
    releaseLicense: '请在仓库根目录提供非空的 LICENSE 并确认字节数。',
    releaseWorkflow: '请核对 .github/workflows 直属目录中的非空 .yml 或 .yaml 文件。',
    releaseChecks: '请提供非空且名称唯一的可信必需检查清单，每项仅保留一份对应结果。',
    releaseCommit: '请核对已固定的发布提交，重新获取该提交的必需检查结果。',
    releaseUnsuccessful: '请确认所有必需检查均已结束且成功后再发布。',
    releaseMissing: '缺少必需检查结果，请补齐后重新检查。',
    releaseIncomplete: '请启用版本、标签和发布检查，全部通过后再继续。',
    disabled: '目标配置已关闭此项检查。',
    invalidFileData: '请核对仓库相对路径，补齐变更文本和对应候选文件树，并提供占位文件的字节数。',
    sensitiveFile: '请移除敏感文件变更，核对 files.sensitivePaths 以及重命名前后的路径。',
    conflictMarkers: '请清除变更文本中残留的合并冲突标记。',
    pathCollision: '请统一文件和目录的大小写，确保候选文件树中的名称互不冲突。',
    invalidPlaceholder: '仅在没有其他文件的子目录中保留零字节 .gitkeep。',
    releasedPlaceholder: '首次发布前须移除所有 .gitkeep，发布后不得重新添加。',
    eventSkipped: '这条规则不适用于当前事件。',
    ruleSkipped: '规则判定当前情况不适用。',
  },
};
