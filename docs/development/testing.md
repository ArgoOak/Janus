# 测试与质量

| 命令                   | 目的                                      |
| ---------------------- | ----------------------------------------- |
| npm run lint           | 检查源代码及类型相关规则，警告也阻断      |
| npm run format:check   | 只读检查格式，主动整理使用 npm run format |
| npm run typecheck      | 严格 TypeScript 检查，不生成文件          |
| npm run check:actions  | 只读核验八份产物、工作流和 Action 引用    |
| npm run check:rulesets | 核对两套规则文件、引用目标和权限          |
| npm test               | Vitest 与 V8 行覆盖率，零测试失败         |
| npm run build          | 构建内部工作区和八个独立 Action           |
| npm run check          | 按顺序执行以上七项                        |

### 打包与固定引用

运行 `npx --no-install vitest run tests/integration/release-artifacts.test.ts` 对照工作区和锁文件的许可、[第三方清单](../../THIRD_PARTY_NOTICES.md)与每个 Action 中的许可原文。配合 `npm run check:actions` 确认打包结果仍与源码一致。该检查不判断许可兼容性。

使用含固定提交历史的 Git 克隆运行 `npm run check:actions`。它先在内存中重新打包，逐字节比对八份 `dist/index.cjs`，同时拒绝缺失和多余文件。随后读取工作流中的 `uses`，要求指定完整提交 SHA。对 Janus 自身引用，还需确认固定提交是当前提交或其祖先，并比对三份复用工作流、八份清单及八份打包文件。检查只读取本地 Git 对象，不验证上游可达性或第三方 Action 内容。浅克隆缺少固定提交时请先补全历史。

CI 只让 `build` 作业检出完整历史。在运行构建前先按 SHA-256 核验 Linux 版 actionlint 1.7.12、检查工作流语法，并运行 `npm run check:actions`。使用 `npx --no-install vitest run tests/integration/distribution.test.ts` 验证固定引用、内容不一致和构建顺序。

修改入口或其依赖后先执行 `npm run build:actions`，再执行 `npx --no-install vitest run tests/integration/actions.test.ts`。提交各入口的 `action.yml` 和生成的 `dist/index.cjs`，不要手改打包文件。构建脚本按实际打包依赖附带许可文本。测试把每个产物复制到独立临时目录，使用合成事件和模拟 API，检查退出码、输出、摘要和敏感信息。真实运行器、权限和工作流调度另行验证。

主动更新时先核对源码和产物，再固定复用工作流里的 Action 提交，最后固定调用方里的工作流提交。同步核对集成测试中的预期 SHA，不能将未提交的工作目录当作固定引用。涉及多层引用时，分阶段验证受影响的测试与构建，全部引用就绪后再运行完整检查。合并时确保依赖提交保留在长期历史中。

### 规则集策略

运行 `npx --no-install vitest run tests/integration/ruleset-recovery.test.ts` 在临时副本演练恢复。测试先保存当前输入和规则文件，再模拟检查来源变化、重新生成和恢复。核对恢复后的全部字节及第二次生成的改动数。`check:rulesets` 只检查输出与当前输入的一致性，恢复前还要从独立复核过的提交确认配置和绑定可信。

运行 `npx --no-install vitest run tests/integration/ruleset-policy.test.ts`。使用合成身份分别检查个人与组织仓库的目标、例外名单、检查来源和合并方式。拒绝无法解析或扩大的授权输入。该测试不使用凭据，不读写线上规则集。

执行 `npm run generate:rulesets` 编译配置依赖并离线生成 18 份规则文件。该命令先解析两个作用域，检查所有输出位置，最后写入内容有变化的文件。连续运行时第二次应显示 `Files changed: 0`。运行 `npx --no-install vitest run tests/integration/generate-rulesets.test.ts` 覆盖重复生成、目标隔离、错误输入及写入前检查。生成命令不会导入或启用规则。

运行 `npm run check:rulesets` 时先编译内部依赖，再从输入重算规则，逐项核对文件清单、结构、引用目标、权限、检查来源和规范化字节。不会修复或删除规则文件。额外的 JSON、权限扩大和仅有空白差异的文件均会阻断构建。排查时先检查输入与策略，确认属于预期修改后才重新生成。CI 的 `build` 作业在工作区构建前运行同一命令。使用 `npx --no-install vitest run tests/integration/check-rulesets.test.ts` 复核失败用例和工作流接线。

运行 `npx --no-install vitest run tests/integration/ruleset-example.test.ts` 执行[导入指南](../guides/rulesets.zh-CN.md)的配置示例。示例只在内存中渲染，不能将合成 ID 用于实际授权。

### 工作流调用与汇总

运行 `actionlint examples/pull-request/minimal.yml examples/pull-request/full.yml` 检查两个调用示例。用 `npx --no-install vitest run tests/integration/pull-request-examples.test.ts tests/integration/actions.test.ts` 验证示例引用与仓库自身工作流一致、令牌权限只读、汇总拒绝异常输出，并将实际配置模板交给隔离运行的 Action 验证三种预设。测试数据为合成 PR 和模拟 API。

PR 按以下顺序运行。前两步不检出候选代码。

1. `janus-branch-policy-master` 或 `janus-branch-policy-develop` 只读事件字段。快速拒绝非法来源，保留两个目标分支现有的必需检查名称。
2. 通过后调用固定提交的 PR 复用工作流，从 base 读取配置。Janus 的 [Standard 配置](../../.github/janus.yml)启用全部检查组。完整工作流再次独立校验名称和来源，并检查标题、提交及文件。`janus-governance` 要求来源和复用工作流都成功，且 `can_proceed` 严格等于字符串 `true`。
3. 治理通过后并行运行五项工程检查。构建作业导入核心包和报告包的编译结果并生成样例报告。`janus-quality` 核对来源、治理和矩阵结果。前序失败或跳过时仍请求汇总，缺失结果不能放行。整次运行被取消时仍须重新取得成功检查。
4. 手动触发及 master 分支推送仅执行工程矩阵和质量汇总。非 PR 的跳过作业使用单独的名称，不能作为 PR 治理通过的证据。

[版本工作流](../../.github/workflows/version-governance.yml)使用独立的 `janus-version-governance` 汇总。核对当前事件对应的调用成功且明确放行，另一项必须跳过。输入见[发布策略](release.md)。

`tests/integration/branch-policy.test.ts` 解析实际工作流，核对作业依赖并用合成事件字段执行内联脚本。每个来源用例同时运行默认配置下的 A01、A02，要求两条规则均执行、无引擎错误，且汇总结论与脚本退出状态及用例预期一致。此对照仅覆盖 Janus 默认策略。另用合成作业结果验证两套汇总脚本，覆盖拒绝、取消、跳过、未知事件和缺失输出。

用 `npx --no-install vitest run tests/integration/branch-policy.test.ts packages/rules/tests` 复核分支治理。保留 `9007199254740992` 与 `9007199254740993` 这组字符串 ID，两者转成 JavaScript 数字后会相等。测试也核对仓库改名、来源或目标 ID 无效，以及同仓库从生产分支向整合分支同步的情况。

运行 `actionlint .github/workflows/ci.yml .github/workflows/version-governance.yml .github/workflows/janus-pr.yml .github/workflows/janus-tag.yml .github/workflows/janus-release.yml` 检查工作流语法。用 `npx --no-install vitest run tests/integration/reusable-workflows.test.ts` 核对三套复用工作流的触发方式、固定引用、输入、只读权限和步骤顺序。测试隔离执行事件校验和最终判断脚本，模拟失败、取消、跳过与缺失输出。实际调度、必需检查和合并按钮需按[启用步骤](bootstrap.md#pr-来源校验)在 GitHub 验证。

行覆盖率目标为整体 90%，核心、规则和配置各 95%，适配器及报告模块各 85%。当前已设置整体、核心、规则、配置、适配器和报告模块阈值。J00 校验版本、npm 发布边界和本地 Markdown 链接。后续增加规则正反例、事件契约、回归、JSON 及真实仓库验收。模拟结果与云端执行分开记录。

可用 `npx --no-install vitest run tests/integration/core-pipeline.test.ts` 单独验证核心包与报告包。测试使用合成事件和示例规则，核对同仓库与 Fork 的身份判定、规则清单预检、缺失与空输入、异常隔离、全部跳过和双语报告。两种语言的控制台与 Markdown 输出应保留规则顺序和放行结论，且不回显测试中的 PR 标题或异常原文。

用 `npx --no-install vitest run packages/config/tests/schema.test.ts` 单独检查 [v1 配置契约](../../schemas/janus.schema.json)。配置包和测试都用 Ajv 离线编译同一份本地契约，测试部分覆盖项、完整文件和错误输入。更改配置字段时同步更新 TypeScript 模型和契约。

用 `npx --no-install vitest run packages/config/tests/loader.test.ts` 复核目标提交读取、YAML 解析和失败诊断。测试提供合成的读取结果，不需要仓库权限。

用 `npx --no-install vitest run packages/config/tests/resolve.test.ts` 复核默认值与合并顺序、显式关闭的检查、列表替换、配置冻结和调用方输入限制。

用 `npx --no-install vitest run packages/config/tests/presets.test.ts` 读取并对照[三种预设](../architecture/configuration.md#三种预设)。增减检查组时，同时核对预设表、测试期望与文档。

用 `npx --no-install vitest run packages/config/tests/validate.test.ts` 验证[合并后的配置](../architecture/configuration.md#格式与规则冲突校验)。反例先通过 YAML 和结构校验，再断言合并阶段的具体错误编号，避免用解析失败代替冲突检测。

用 `npx --no-install vitest run packages/config/tests/version.test.ts` 复核[配置版本兼容性](../architecture/configuration.md#配置版本兼容性)。分别从 YAML、程序传入的对象和模拟目标读取器验证，确保版本不受支持时保留专用错误编号。

用 `npx --no-install vitest run tests/integration/config-pipeline.test.ts` 联合验证配置包、核心包与报告包。测试按仓库 ID、提交 SHA 和路径核对读取请求。目标文件确认缺失时使用 Standard，读取或校验失败时不执行规则。同仓库与 Fork 两组用例保持 PR 内容不变，切换目标提交，检查示例规则的阻断与放行结果。

配置模型和契约测试中的 `expectTypeOf` 断言由 `npm run typecheck` 验证。单独运行 Vitest 只验证运行时行为，完整复核使用 `npm run check`。

用 `npx --no-install vitest run packages/rules/tests/branch-name.test.ts` 验证 [A01 分支名称检查](../architecture/rule-engine.md#a01-分支名称检查)。对照默认值与仓库配置，分别检查分支全名刚好达到和超过上限的结果。构建后可运行 [README 示例](../../README.zh-CN.md#检查-pr-并预览报告)验证 ESM 导出与报告。

用 `npx --no-install vitest run packages/rules/tests/pull-request-source.test.ts` 验证 [A02 合并来源与目标矩阵](../architecture/rule-engine.md#a02-合并来源与目标矩阵)。默认配置下对 15 种来源逐一核对两个目标和两种仓库身份，再验证自定义分支名、检查开关以及身份无效时的阻断提示。

用 `npx --no-install vitest run packages/rules/tests/pull-request-title.test.ts` 验证 [A03 PR 标题检查](../architecture/rule-engine.md#a03-pr-标题检查)。覆盖中英文标题、可选范围、破坏性变更标记、预设与开关、自定义类型和 Unicode 长度边界。分支及来源通过时，标题违规仍须阻断，报告不回显原始标题。

用 `npx --no-install vitest run packages/rules/tests/commit-message.test.ts packages/rules/tests/pull-request-title.test.ts packages/core/tests/executor.test.ts packages/core/tests/registry.test.ts` 复核 [A04 提交信息检查](../architecture/rule-engine.md#a04-提交信息检查)。使用同一批提交对照 Relaxed 与 Strict，分别验证关闭时不取数据、缺失清单时阻断、已收集空清单时通过，以及警告与标题失败同时出现时的汇总结论。

用 `npx --no-install vitest run packages/rules/tests/version.test.ts packages/rules/tests/branch-name.test.ts packages/rules/tests/pull-request-source.test.ts tests/integration/branch-policy.test.ts` 复核 [A05 版本检查](../architecture/rule-engine.md#a05-版本检查)和共用解析逻辑的分支规则。对照标签和发布事件，验证版本线隔离、乱序历史、超大数字、预发布顺序、配置前缀及中英文报告。构建后可运行[候选版本示例](../../README.zh-CN.md#检查候选版本)。

用 `npx --no-install vitest run packages/rules/tests/tag.test.ts packages/rules/tests/version.test.ts` 复核 [A06 标签检查](../architecture/rule-engine.md#a06-标签检查)。验证正式版和预发布的来源、附注标记、两种完整提交 ID、目标快照不一致、独立开关及双语报告。构建后运行[候选版本示例](../../README.zh-CN.md#检查候选版本)，逐项替换附注、分支和提交，确认 A05 通过时 A06 仍能阻断。

用 `npx --no-install vitest run packages/rules/tests/files.test.ts tests/integration/config-pipeline.test.ts packages/config/tests/validate.test.ts` 复核 [A07 文件检查](../architecture/rule-engine.md#a07-文件检查)。覆盖重命名两端、冲突标记、未修改文件和目录的大小写冲突、占位生命周期、清单缺失与报告脱敏。配置集成测试直接使用 `sensitivePathRule`，对比同仓库和 Fork PR 变更自身配置前后的判定。

用 `npx --no-install vitest run packages/rules/tests/release.test.ts packages/rules/tests/tag.test.ts packages/rules/tests/version.test.ts packages/core/tests/aggregate.test.ts` 复核 [A08 发布检查](../architecture/rule-engine.md#a08-发布检查)。测试分别覆盖首发占位、文件缺失、错误来源、必需项缺失或重复、提交不匹配、未完成的检查及组合失败。构建后运行[完整示例](../../README.zh-CN.md#检查发布条件)并核对中英文报告。

用 `npx --no-install vitest run packages/github/tests/adapter.test.ts` 验证[只读 GitHub 适配器](../architecture/github.md)。测试在网络边界替换 `fetch`，仅使用合成数据，覆盖来源身份、快照变化、分页、文件树及完整文本、配置缺失与读取失败、标签解引用、历史版本及检查结果。不要向测试提供真实令牌。

根目录类型检查和 Vitest 将 `@janus/config`、`@janus/core`、`@janus/github`、`@janus/rules` 和 `@janus/reporter` 解析到源码，独立 CI 任务可在没有 `dist` 的工作区运行。各依赖包构建时清空源码映射，通过已构建的声明检查依赖。首次构建在根目录运行 `npm run build`，核心包先于配置包和报告包构建，规则包和 GitHub 适配器还需要配置包的声明。
