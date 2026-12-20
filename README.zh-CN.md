# Janus

[English](README.md) · [文档地图](docs/README.md) · [参与开发](CONTRIBUTING.md) · [安全反馈](SECURITY.md)

Janus 用于在多个 GitHub 仓库之间复用分支和标签保护策略。计划提供可导入的 Ruleset JSON、独立 Action 和可复用工作流。Janus 自身也将使用同一套规则。

**J01 · 核心基础设施。** 内部包 `@janus/core` 负责执行规则和汇总结果，`@janus/reporter` 将同一批结果渲染为控制台文本和 Markdown 报告。工作流复用和规则文件分别计划在 J06、J07 提供，暂时没有可供其他仓库安装的版本。

## 在本机验证

准备 Node.js 24 和 npm，在仓库根目录执行

```sh
npm ci --ignore-scripts
npm run check
```

依次检查代码、格式和类型，运行测试、统计覆盖率并构建工作区。只需重复测试时使用 `npm test`。本地检查无需 GitHub 凭据。

## 预览报告

构建完成后，在工作区根目录使用 Node.js 的 ES 模块运行以下示例。

```js
import { renderReports } from '@janus/reporter';

const report = renderReports([{ id: 'JANUS-PR-001', status: 'passed' }]);
process.stdout.write(report.consoleText);
```

通过 `report.markdown` 获取 Markdown 摘要，通过 `report.summary.canProceed` 读取放行判定。报告包只返回文本和摘要，文件写入和 GitHub 发布由调用方负责。

## 参与开发

查阅[任务索引](docs/planning/TASKS.md)，在自己的 Fork 中从 `develop` 创建 `docs/getting-started` 等任务分支，向上游 `develop` 提交 PR。仅上游发布和热修复分支可以向 `master` 提交 PR。

[MIT 许可证](LICENSE) · [变更日志](CHANGELOG.md)
