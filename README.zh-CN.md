# Janus

[![English](docs/badges/language.zh-CN.svg)](README.md)
[![文档地图](docs/badges/roadmap.zh-CN.svg)](docs/README.md)
[![参与开发](docs/badges/contribute.zh-CN.svg)](CONTRIBUTING.md)
[![安全反馈](docs/badges/security.zh-CN.svg)](SECURITY.md)

Janus 用于在多个 GitHub 仓库之间复用分支和标签保护策略。提供可导入的 Ruleset JSON、独立 Action 和可复用工作流。Janus 已在自身 PR 中使用这些检查。

使用 `@janus/rules` 在本地检查分支名、PR 来源、标题、提交信息、文件、发布版本、附注标签和发布条件。`@janus/config` 已定义[配置类型](docs/architecture/configuration.md)。[v1 JSON Schema](schemas/janus.schema.json) 描述仓库配置文件的结构。使用 `parseConfigYaml(text)` 校验不超过 64 KiB 的单份 YAML 1.2 文档，返回文件中指定的配置。使用 `resolveConfig` 应用默认值和预设。内部 GitHub 适配器只执行读取操作。内部包 `@janus/core` 负责执行规则和汇总结果，`@janus/reporter` 将同一批结果渲染为控制台文本和 Markdown 报告。独立 Action 和复用工作流已可在本地审阅。接入前请阅读 [v0.1.0 试用说明](docs/releases/v0.1.0.md)，升级前请核对[变更日志](CHANGELOG.md)。[共享策略](docs/architecture/configuration.md#规则集与授权主体)已在内存中定义个人与组织仓库的九条规则集，已生成[个人](rulesets/personal)与[组织](rulesets/organization)两套 JSON，默认禁用，指定用户为 Vestigor。复用前先核对并替换[用户与应用绑定](configs/ruleset-bindings.yml)，再执行 `npm run generate:rulesets`。此命令仅写入本地文件。

## 导入仓库规则

按[导入与恢复指南](docs/guides/rulesets.zh-CN.md)操作。[离线示例](examples/rulesets)演示如何自定义生产分支、标签前缀和发布负责人。使用 `npm run check:rulesets` 只读核对全部 18 份本地规则文件。

## 在本机验证

准备 Node.js 24、npm 和完整 Git 克隆，在仓库根目录执行

```sh
npm ci --ignore-scripts
npm run check
```

依次检查代码、格式、类型和发布产物，运行测试、统计覆盖率并构建工作区。单独执行 `npm run check:actions` 可只读比对八份打包文件和固定引用的 Janus 文件，本地 Git 历史须包含所引用的提交。主动修改源码后，用 `npm run build:actions` 重新生成产物。只需重复测试时使用 `npm test`。本地检查无需 GitHub 凭据。

## 选择预设

按[PR 接入指南](examples/pull-request/README.zh-CN.md)选择一份配置和一份只读工作流。每种预设都提供了通过与拒绝的示例。

| 模板                             | 启用的检查         | 提交信息检查模式 |
| -------------------------------- | ------------------ | ---------------- |
| [Minimal](configs/minimal.yml)   | 分支名称与 PR 来源 | 关闭             |
| [Standard](configs/standard.yml) | 全部八组           | Relaxed          |
| [Strict](configs/strict.yml)     | 全部八组           | Strict           |

选择一份模板，复制到目标仓库的 `.github/janus.yml`。已有配置时，修改 `preset` 并核对显式覆盖项。预设名称区分大小写，省略时使用 Standard。当前可在本地验证[各组配置](docs/architecture/configuration.md#三种预设)，复制模板不会安装工作流或修改 GitHub Rulesets。

## 校验并合并配置

构建完成后，在工作区根目录用 Node.js 的 ES 模块运行以下示例。

```js
import { readFileSync } from 'node:fs';
import { parseConfigYaml, resolveConfig } from '@janus/config';

const file = parseConfigYaml(readFileSync('configs/strict.yml', 'utf8'));
const config = resolveConfig(file, { locale: 'zh-CN' });
console.log(config.preset, config.messages.commitMode); // Strict Strict
```

顶层 `version` 填数字 `1`。缺少版本或版本格式无效时报告 `JANUS-ERR-CONFIG-007`。遇到 `version: 2` 等[尚未支持的配置版本](docs/architecture/configuration.md#配置版本兼容性)，Janus 在解释 v1 字段前报告 `JANUS-ERR-CONFIG-019`。请选用兼容版本，或按 [v1 契约](schemas/janus.schema.json) 逐项核对后再调整文件。

解析后调用 `resolveConfig` 检查[合并后的配置](docs/architecture/configuration.md#格式与规则冲突校验)。例如，只把生产分支改成 `develop` 会与默认整合分支同名，触发 `JANUS-ERR-CONFIG-012`。请为两个长期分支设置不同的名称，并保留至少一组检查。

无效输入会抛出 `JanusError`，应保持阻断并显示错误编号。仓库检查使用 `loadTargetConfig(event, read)`，由[可信读取器](docs/architecture/configuration.md#目标配置读取与-yaml-校验)按目标提交读取配置。只有确认文件不存在时才返回 `undefined`，将其传给 `resolveConfig` 即可使用 Standard 默认值。调用方只能覆盖报告语言。仓库配置按字段覆盖预设，列表整体替换。

## 检查 PR 并预览报告

构建后在仓库根目录用 Node.js ES 模块运行下例。把 `fix/task-name` 改为 `fix/owner/task` 可验证多余层级会被拒绝。A01 检查来源名称和长度，A02 检查仓库身份和分支组合。只将目标分支改为 `master`，可观察名称合规的任务分支如何被 A02 拒绝。

```js
import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry } from '@janus/core';
import { renderReports } from '@janus/reporter';
import {
  branchNameRule,
  pullRequestSourceRule,
  pullRequestTitleRule,
  commitMessageRule,
  fileRules,
} from '@janus/rules';

const repository = { id: '101', fullName: 'example/project' };
const target = { repository, name: 'develop', sha: 'a'.repeat(40) };
const source = { repository, name: 'fix/task-name', sha: 'b'.repeat(40) };
const event = { kind: 'pull_request', number: 1, title: 'fix(ui): 修复搜索按钮', target, source };
const config = resolveConfig(undefined, { locale: 'zh-CN' });
const facts = {
  commits: [{ sha: source.sha, message: 'fix(ui): 修复搜索按钮' }],
  files: [{ path: 'src/search.ts', content: 'export const enabled = true;' }],
  tree: [{ path: 'src/search.ts' }, { path: 'docs/.gitkeep', size: 0 }],
  versions: [],
};
const registry = new RuleRegistry([
  branchNameRule,
  pullRequestSourceRule,
  pullRequestTitleRule,
  commitMessageRule,
  ...fileRules,
]);
const results = executeRules(registry, { event, config, facts });
const report = renderReports(results, config.locale);
process.stdout.write(report.consoleText);
```

A03 检查 PR 标题。试着去掉 `fix(ui): ` 前缀，观察第三条规则如何阻断。标题使用 `类型(范围)!: 描述`，范围和 `!` 均可省略。类型须在 `messages.types` 中，英文冒号后留一个空格。`messages.titleMaxLength` 默认限制完整标题为 100 个 Unicode 码点。Standard 和 Strict 默认启用 A03，Minimal 默认关闭。

A04 逐条检查 `facts.commits` 中的提交首行。将示例中的 `message` 改成 `临时修改`，保持 PR 标题不变。默认 `Relaxed` 模式会警告，其他检查通过时仍可放行。把 `resolveConfig` 的第一个参数改成 `{ version: 1, preset: 'Strict' }`，同一条提交就会阻断。Minimal 默认跳过 A04。启用时必须提供完整清单，读取失败时不能传空数组。

A07 的 `fileRules` 包含四项文件检查。试着将示例里的 `content` 改为 `'<<<<<<< HEAD'`，或在 `tree` 中增加 `{ path: 'SRC/other.ts' }`。前者会检出冲突标记，后者会检出目录大小写冲突。

`files` 列出变更及完整候选文本，二进制和删除项分别标记为 `kind: 'binary'` 和 `kind: 'removed'`。`tree` 列出候选提交的全部文件，`.gitkeep` 需提供字节数 `size`。`versions` 列出既有发布版本，包含预发布。读取不完整时请阻断检查。

在[目标配置](docs/architecture/configuration.md#敏感路径)中将 `files.sensitivePaths` 设为 `['private/', 'config/local.json']`，即可额外保护目录和文件。目录以 `/` 结尾。默认检查 `.env`、`.env.*`（保留 `.env.example`）以及 `.pem`、`.key`、`.p12`、`.pfx` 文件。详见 [A07 文件检查](docs/architecture/rule-engine.md#a07-文件检查)。

按默认配置，普通任务分支只能向 `develop` 提交 PR，Fork 也遵循此限制。只有同仓库的 `release/X.Y.Z` 和 `hotfix/X.Y.Z` 能进入 `master`，二者也可以同步回 `develop`。同仓库的 `master` 可以向 `develop` 同步。线上接入时应从可信事件读取两个仓库的数字 ID，并保留为十进制字符串。

通过 `report.markdown` 获取 Markdown 摘要，通过 `report.summary.canProceed` 读取放行判定。报告包只返回文本和摘要，文件写入和 GitHub 发布由调用方负责。

报告支持简体中文（`zh-CN`）和英文（`en`），省略第二个参数时默认使用英文。切换语言不会改变汇总结果、规则编号或错误编号。

若在生成结果前抛出 `JanusError`，可从 `@janus/reporter` 导入 `formatDiagnostic`，调用 `formatDiagnostic(error.code, 'zh-CN')` 获取修复提示。请同时展示错误编号，并保持检查阻断。

## 检查候选版本

构建后在仓库根目录独立运行以下 ES 模块。示例使用模拟数据，不会创建标签。

```js
import { resolveConfig } from '@janus/config';
import { executeRules, RuleRegistry } from '@janus/core';
import { renderReports } from '@janus/reporter';
import { versionRule, tagRule } from '@janus/rules';

const target = {
  repository: { id: '101', fullName: 'example/project' },
  name: 'release/1.2.4',
  sha: 'a'.repeat(40),
};
const event = {
  kind: 'tag',
  target,
  tag: { name: 'v1.2.4-rc.1', commitSha: target.sha, annotated: true },
};
const facts = { versions: ['2.0.0', '1.2.4-beta.10', '1.2.3'] };
const config = resolveConfig(undefined);
const results = executeRules(new RuleRegistry([versionRule, tagRule]), { config, event, facts });
console.log(renderReports(results, 'zh-CN').consoleText);
```

同一补丁版本的 `rc.1` 晚于 `beta.10`，而 `2.0` 版本线不影响 `1.2` 的维护，因此候选版本通过。将标签改为 `v1.2.4-beta.10` 可验证重复版本，改为 `v1.2.4-beta.9` 可验证版本回退。

历史清单应包含所有既有发布和预发布，版本号不带标签前缀。使用 `release` 事件时，还要将 `event.version` 设为去掉前缀的完整版本号。[A05](docs/architecture/rule-engine.md#a05-版本检查) 检查版本顺序，[A06](docs/architecture/rule-engine.md#a06-标签检查) 核对标签类型、来源分支和指向的提交。任一检查失败都会阻断候选版本。

预发布使用对应的 `release/X.Y.Z`，正式版使用 `branches.production` 指定的生产分支（默认 `master`）。从可信分支独立取得 `target.sha`，将标签解引用到提交后填写 `tag.commitSha`。仅在确认对象类型为附注标签后填写 `annotated: true`。分别将示例中的 `annotated` 改为 `false`、目标分支改为 `develop` 或 `commitSha` 改为 `'b'.repeat(40)`，可查看对应的阻断提示。规则只读取传入的快照。

## 检查发布条件

构建后在仓库根目录独立运行以下 ES 模块。示例用模拟数据检查首个试用版本 `v0.1.0`，不会创建标签或发布版本。标签没有预发布后缀，因此目标为 `master`。`checkRelease` 一次核对版本、标签、发布文件和必需检查结果。

```js
import { resolveConfig } from '@janus/config';
import { renderReports } from '@janus/reporter';
import { checkRelease } from '@janus/rules';

const sha = 'a'.repeat(40);
const event = {
  kind: 'release',
  target: {
    repository: { id: '101', fullName: 'example/project' },
    name: 'master',
    sha,
  },
  version: '0.1.0',
  tag: { name: 'v0.1.0', annotated: true, commitSha: sha },
};
const facts = {
  versions: [],
  tree: [
    { path: 'CHANGELOG.md', size: 128 },
    { path: 'LICENSE', size: 1024 },
    { path: '.github/workflows/ci.yml', size: 512 },
  ],
  requiredChecks: ['quality', 'governance'],
  checkResults: [
    { name: 'quality', status: 'passed', commitSha: sha },
    { name: 'governance', status: 'passed', commitSha: sha },
  ],
};
const results = checkRelease({ config: resolveConfig(undefined), event, facts });
const report = renderReports(results, 'zh-CN');
console.log(report.consoleText);
if (!report.summary.canProceed) process.exitCode = 1;
```

保留两个必需检查名称，删除第二条结果，即可看到缺失提示。向文件树加入 `{ path: 'docs/.gitkeep', size: 0 }`，首次发布也会阻断。示例中的检查名和字节数仅用于演示。接入时提供完整候选文件树及根目录变更日志、许可证和工作流的实际字节数。必需检查名称应从可信策略独立取得，逐项核实结果来源和提交。

建议使用 Standard 或 Strict。关闭任何必需检查组都会阻断完整检查。接入前请阅读[发布清单](docs/architecture/rule-engine.md#a08-发布检查)。调用方遇到异常须停止，实际发布仍需单独授权。

## 读取 GitHub 事件

构建后在可信的 Node.js 代码中调用适配器。下面只检查 PR 来源。传入独立核实的仓库身份（如 `{ id: '101', fullName: 'example/project' }`）、GitHub PR 事件载荷和只读令牌。仅定义函数不会发起请求。

```js
import { readGitHubInput } from '@janus/github';
import { executeRules, RuleRegistry } from '@janus/core';
import { pullRequestSourceRule } from '@janus/rules';
import { renderReports } from '@janus/reporter';

export async function previewSource(repository, payload, readToken) {
  const input = await readGitHubInput(
    { eventName: 'pull_request', repository, payload, facts: [] },
    readToken,
  );
  const results = executeRules(new RuleRegistry([pullRequestSourceRule]), input);
  return renderReports(results, input.config.locale);
}
```

省略 `facts` 时按启用的检查组收集所需数据。出现异常须停止。推送和发布事件还需独立固定可信目标。权限与限制见[适配器契约](docs/architecture/github.md)。执行 `npx --no-install vitest run packages/github/tests/adapter.test.ts` 可离线验证模拟场景。

## 单独调用 Action

八个独立入口均使用 Node.js 24。下例使用固定提交的 Action 检查 PR 来源，接入前请审阅该提交。无需检出或执行 PR 代码。

```yaml
on:
  pull_request:
    branches: [master, develop]
    types: [opened, synchronize, reopened, edited, ready_for_review]
permissions:
  contents: read
  pull-requests: read
jobs:
  check-source:
    runs-on: ubuntu-latest
    steps:
      - uses: ArgoOak/Janus/actions/pull-request-source@76d97242a0dae7d4ef687386f321d4e8150bcb2a
```

| 调用路径                      | 检查内容         | 事件                 |
| ----------------------------- | ---------------- | -------------------- |
| `actions/branch-name`         | A01 分支名       | PR 或分支推送        |
| `actions/pull-request-source` | A02 PR 来源      | PR                   |
| `actions/pull-request-title`  | A03 PR 标题      | PR                   |
| `actions/commit-message`      | A04 提交信息     | PR                   |
| `actions/version`             | A05 版本顺序     | 标签推送或 `release` |
| `actions/tag`                 | A06 附注标签     | 标签推送或 `release` |
| `actions/files`               | A07 仓库文件     | PR                   |
| `actions/release`             | A08 完整发布条件 | `release`            |

- `token` 默认使用 `github.token`。授予 `contents: read`，PR 另需 `pull-requests: read`，完整发布检查另需 `checks: read`。可传 `locale`（`en`、`zh-CN`）覆盖目标配置的报告语言。
- PR 从 base 提交读取配置。推送和发布必须提供独立核实的可信分支短名 `target_branch` 和完整提交 `target_sha`。不要用候选标签或推送事件的 SHA 作为信任依据。
- `actions/release` 还需从可信策略传入 `required_checks`，如 `'[{"name":"quality","appId":"123"}]'`。替换为实际检查名和应用 ID。它同时检查版本、标签、文件树及必需检查结果。
- 从日志和步骤摘要查看报告。输出 `status` 为 `passed` 或 `warning` 时，`can_proceed` 为字符串 `true`。失败、跳过或输入无效时返回 `false` 并以非零状态退出。只调用当前策略已启用且适用于该事件的入口。

## 调用复用工作流

以下三个示例分别放在调用仓库的独立工作流文件中。先审阅固定提交的工作流及其引用的 Action，并确认调用仓库可以访问两者。调用仓库需允许使用 Janus。无须传递自定义密钥或检出候选代码。可在 `with` 中添加 `locale: zh-CN`。

- PR 依次检查分支名、来源、标题、提交和文件。来源被拒绝时停止后续步骤。完整工作流要求这些检查全部启用，适合 Standard 和 Strict。使用 Minimal 时单独调用 A01、A02。
- 标签推送检查附注标签和版本。发布事件用 A08 复核完整发布条件。示例中的 `published` 发生在发布之后，只能约束下游作业，无法阻止已经发生的发布。
- 示例使用 `master` 和 `v*`。按实际配置调整。由维护者独立核实目标分支的提交，在推送标签前更新受信任的仓库变量 `JANUS_TARGET_SHA`，发布时再次核对。将 `JANUS_REQUIRED_CHECKS` 设置为上文的检查数组 JSON。并行发布时，分别固定每个候选版本的目标，避免共用可变的 SHA。

```yaml
on:
  pull_request:
    branches: [master, develop]
    types: [opened, synchronize, reopened, edited, ready_for_review]
jobs:
  policy:
    permissions:
      contents: read
      pull-requests: read
    uses: ArgoOak/Janus/.github/workflows/janus-pr.yml@852643bc81fd800ba6854e9b0a4cf3f41bb5d2ea
```

```yaml
on:
  push:
    tags: ['v*']
jobs:
  policy:
    permissions:
      contents: read
    uses: ArgoOak/Janus/.github/workflows/janus-tag.yml@852643bc81fd800ba6854e9b0a4cf3f41bb5d2ea
    with:
      target_branch: master
      target_sha: ${{ vars.JANUS_TARGET_SHA }}
```

```yaml
on:
  release:
    types: [published]
jobs:
  policy:
    permissions:
      contents: read
      checks: read
    uses: ArgoOak/Janus/.github/workflows/janus-release.yml@852643bc81fd800ba6854e9b0a4cf3f41bb5d2ea
    with:
      target_branch: master
      target_sha: ${{ vars.JANUS_TARGET_SHA }}
      required_checks: ${{ vars.JANUS_REQUIRED_CHECKS }}
```

下游作业声明 `needs: policy` 并要求 `needs.policy.result == 'success' && needs.policy.outputs.can_proceed == 'true'`。任何必需步骤跳过、取消、失败或缺失输出都不能放行。工作流不修改仓库、标签或发布。

## 参与开发

查阅[任务索引](docs/planning/TASKS.md)，在自己的 Fork 中从 `develop` 创建 `docs/getting-started` 等任务分支，向上游 `develop` 提交 PR。仅上游发布和热修复分支可以向 `master` 提交 PR。

[MIT 许可证](LICENSE) · [第三方许可](THIRD_PARTY_NOTICES.md) · [变更日志](CHANGELOG.md)
