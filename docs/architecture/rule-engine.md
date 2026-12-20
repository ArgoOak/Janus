# 规则引擎设计

输入包含受信任配置、事件种类、目标仓库和提交、来源仓库和引用，以及按需收集的文件或版本事实。分支名相同不代表仓库相同。适配器负责网络和分页，规则仅处理传入值。

## 规范化输入

`@janus/core` 导出 `JanusInput<Config>`。调用方提供从目标提交解析的只读配置 `config`、规范化事件 `event` 和可选的 `facts`。配置系统使用 `JanusInput<ResolvedConfig>`，配置类型见[配置数据模型](configuration.md#配置数据模型)。只读类型约束 TypeScript 调用方，外部数据仍需经适配器校验。

| `event.kind`   | 目标快照以外的输入                    |
| -------------- | ------------------------------------- |
| `pull_request` | 来源分支快照、PR 编号和标题           |
| `branch`       | 待检查的来源分支快照                  |
| `tag`          | 标签名、解引用后的提交 SHA 和附注标记 |
| `release`      | 标签信息和候选版本                    |

`target` 固定可信仓库、分支及提交 SHA。分支名省略 `refs/heads/`。标签指向的提交单独记录，便于与可信目标比较。同一托管服务内，`getPullRequestOrigin` 只比较来源与目标的仓库 ID。ID 用无前导零的正十进制字符串表示，禁止先转为浮点数。无效 ID 抛出 `JanusError`，仓库名称仅供显示。

`facts` 可按需提供提交、变更文件、候选文件树、已有版本、必需检查清单及结果。缺失字段表示未知，空数组表示已收集且结果为空。分页不完整时不得将部分数据标作完整集合。需要该事实的规则必须在缺失时阻断。

## 规则注册表

每条规则有稳定 ID、名称、适用范围与判断函数。编号使用 JANUS 加分类与序号，例如 `JANUS-BRANCH-002`。分类包括 BRANCH、PR、COMMIT、VERSION、TAG、REPO、RELEASE、CONFIG 和 SYSTEM。

从 `@janus/core` 导入 `Rule<Config>` 定义规则，用 `new RuleRegistry(rules)` 一次登记。编号末尾使用三位十进制数字，`isRuleId` 可校验外部编号格式。注册表拒绝重复 ID、空白名称、缺失判断函数、空事件范围以及未知或重复的事件和事实。即使两条规则适用于不同事件，也不能共用同一 ID。

- `get(id)` 查找已注册的规则。未找到时返回 `undefined`，调用方须将配置中引用的未知编号视为错误。
- `list()` 按登记顺序列出规则，`list('pull_request')` 等调用按事件筛选。结果列表与内部存储分离，规则元数据及其数组在登记时复制并冻结。
- `events` 声明适用事件，`requires` 声明必需事实。可选的 `isEnabled(config)` 只接收可信配置，在事件匹配后、检查必需事实前执行，必须同步返回布尔值。登记和查询都不会调用 `evaluate`。判断函数同步返回 `RuleDecision`，警告、失败与跳过必须提供原因键。规则编号由注册表保存，判断函数无需重复返回。

## 规则执行与结果

调用 `executeRules(registry, input, enabledIds?)` 得到按登记顺序排列的 `RuleResult` 列表。第三个参数由调用方根据可信配置提供，省略时选中全部规则。显式选择只决定执行哪些规则，改变清单顺序不会改变执行顺序。

执行前检查配置对象、事件种类和完整清单。注册表为空、显式清单为空、编号未知或重复时抛出 `JanusError`（继承 `TypeError`），调用方必须阻断本次检查。适配器仍负责校验完整事件与事实内容，配置解析由 J02 实现。

| 场景                       | 单条规则的结果                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| 事件不适用                 | `skipped`，原因为 `executor.eventNotApplicable`。不检查该规则的必需事实。                     |
| 规则开关关闭               | `skipped`，原因为 `executor.disabled`。不读取必需事实，不调用判断函数。                       |
| 开关返回非布尔值或抛出异常 | 分别以 `executor.invalidDecision` 或 `executor.exception` 阻断，其他规则继续执行。            |
| 必需集合缺失或类型错误     | `failed`，原因为 `executor.missingFacts`。`missingFacts` 列出全部缺失项，空数组视为已收集。   |
| 规则同步返回有效判断       | 保留 `passed`、`failed`、`warning` 或 `skipped`。规则只能在明确不适用时主动跳过，并给出原因。 |
| 判断格式无效或返回 Promise | `failed`，原因为 `executor.invalidDecision`。                                                 |
| 判断函数抛出异常           | `failed`，原因为 `executor.exception`。不回传异常原文或调用栈。                               |

每条结果使用注册表中的 ID。仅保留约定的诊断字段，规则不能覆盖 ID。单条失败不影响后续规则执行。报告层负责对诊断字段脱敏并提供中英文输出。

例如外部 Fork 的 `release/1.0.0` 指向上游 `master` 时，即使名称合法也应拒绝。提示贡献者在 Fork 中创建普通任务分支并向上游 `develop` 提交。

## A01 分支名称检查

`@janus/rules` 导出 `branchNameRule`（`JANUS-BRANCH-001`）。对 `branch` 和 `pull_request` 事件检查 `source.name`。先检查全名长度，再按下表匹配。长度按 JavaScript 字符串的 `length` 计算，与配置校验一致。默认上限 100，包含类型和斜杠。

| 分类         | 格式                                                                                  |
| ------------ | ------------------------------------------------------------------------------------- |
| 长期分支     | 精确匹配 `branches.production` 或 `branches.integration`，默认 `master`、`develop`。  |
| 普通任务     | `类型/任务名`，类型来自 `branches.taskTypes`。仓库自定义列表整体替换默认值。          |
| 实验         | `spike/任务名`，与普通任务分开识别。                                                  |
| 发布和热修复 | `release/X.Y.Z` 或 `hotfix/X.Y.Z`，每段为零或无前导零的正整数。预发布后缀只用于标签。 |

任务名由小写 ASCII 字母和数字组成，可用单个连字符分隔非空片段，不允许额外的用户名层。版本分支的格式属于名称检查，关闭 A05 不影响此约束。

超长和格式错误分别报告 `branchName.tooLong` 和 `branchName.invalid`，双语提示不回显来源名称。关闭 `checks.branchName` 后，显式执行该规则返回 `skipped`（`branchName.disabled`）。只运行此规则且跳过时，汇总仍阻断。名称通过仅表示格式正确，PR 的来源、仓库身份与目标由 A02 单独判定。

## A02 合并来源与目标矩阵

`@janus/rules` 导出 `pullRequestSourceRule`（`JANUS-BRANCH-002`），只检查 `pull_request` 事件。目标必须精确匹配可信配置的 `branches.production` 或 `branches.integration`。下表使用默认名称。

| 来源分支                     | 同仓库 → master | 同仓库 → develop | Fork → master | Fork → develop |
| ---------------------------- | --------------- | ---------------- | ------------- | -------------- |
| 普通任务                     | 拒绝            | 允许             | 拒绝          | 允许           |
| release/X.Y.Z、hotfix/X.Y.Z  | 允许            | 允许             | 拒绝          | 拒绝           |
| master                       | 拒绝            | 允许             | 拒绝          | 拒绝           |
| develop、spike、未识别的名称 | 拒绝            | 拒绝             | 拒绝          | 拒绝           |

`getPullRequestOrigin` 比较两个仓库的 ID。ID 缺失或无效时返回失败，报告给出修复提示。不能用仓库显示名、分支名或 SHA 推断同仓库身份。目标不在两个长期分支中时一律拒绝。

A02 与 A01 共用来源分类。即使关闭 A01，版本号格式错误或额外嵌套的分支也不属于允许的来源。全名长度由 A01 检查。关闭 `checks.pullRequestSource` 时 A02 跳过，单独通过 A01 只表示名称合规。这些检查不验证分支的创建起点，也不授予 GitHub 合并权限。

## A03 PR 标题检查

`@janus/rules` 导出 `pullRequestTitleRule`（`JANUS-PR-001`），只检查 `pull_request` 事件的 `title`。标题格式为 `类型(范围)!: 描述`，例如 `fix: 修复搜索`、`feat(api)!: replace the response format`。

- 类型按目标配置 `messages.types` 精确匹配，仓库自定义列表整体替换默认值。
- 范围可省略。提供时使用一对英文圆括号，内容非空，不嵌套括号。破坏性变更标记 `!` 可独立使用，位置紧邻英文冒号之前。
- 英文冒号后留一个半角空格。标题必须是单行文本，不允许控制字符。范围和描述不能带首尾空白，也不能只含空白或 Unicode 格式字符。
- 按 Unicode 码点统计完整标题，类型、范围、标记、分隔符和描述均计入 `messages.titleMaxLength`，默认上限为 100。

关闭 `checks.pullRequestTitle` 时规则跳过。启用后，格式错误、类型不在允许列表内、超长分别返回 `pullRequestTitle.invalid`、`pullRequestTitle.type`、`pullRequestTitle.tooLong`。三者均阻断，提交信息的 `Relaxed` 模式不改变标题判定。两种语言的报告只使用固定提示，不回显标题原文。

## A04 提交信息检查

`@janus/rules` 导出 `commitMessageRule`（`JANUS-COMMIT-001`），适用于 `pull_request`。通过 `executeRules` 运行，执行器先检查目标配置中的 `checks.commitMessage`。Minimal 默认关闭，不需要收集提交清单。

启用时提供完整的 `facts.commits`。每项包含 `sha` 和 `message`。规则逐条读取首行，以 LF 或 CRLF 分隔，沿用 A03 的格式和 `messages.types`，不套用 PR 专属的 `messages.titleMaxLength`。正文和尾注不参与检查。空首行不会被后续正文替代，合并提交、fixup 和 squash 提交也按同一格式检查。

| 输入                                   | Relaxed | Strict |
| -------------------------------------- | ------- | ------ |
| 所有首行合规，或确认已收集且清单为空   | 通过    | 通过   |
| 存在格式或类型违规                     | 警告    | 失败   |
| 清单缺失、类型错误或条目缺少字符串消息 | 失败    | 失败   |

每批提交只产生一个结果。首行违规使用 `commitMessage.invalid`，`actual` 为违规数的十进制字符串，`expected` 为 `0`。报告不回显原始消息或提交 SHA。清单缺失或类型错误时执行器返回 `executor.missingFacts`。条目不可读时规则返回 `commitMessage.invalidData`。警告不能抵消其他检查的失败。

## A05 版本检查

`@janus/rules` 导出 `versionRule`（`JANUS-VERSION-001`）。适用于 `tag` 和 `release` 事件。Standard、Strict 默认启用，Minimal 默认关闭。关闭 `checks.version` 后不请求历史清单。分支版本段仍由 A01 和 A02 独立检查。

- `event.tag.name` 为短名，按字面匹配 `tags.prefix`（默认 `v`）。去掉一次前缀后应为 `X.Y.Z`，可附加 `-alpha.N`、`-beta.N` 或 `-rc.N`。仅允许 ASCII 十进制数字，X、Y、Z 可为零，N 为正整数。各段禁止前导零。Janus 的发布格式不接受构建元数据及其他预发布标识。
- `release` 的 `event.version` 与去掉前缀后的版本号完全相同。附注、来源和指向由 A06 检查。
- `facts.versions` 提供本次操作之前的完整版本清单，包含预发布，使用不带前缀的版本号。适配器应按事件身份区分当前操作和既有记录，不能按候选版本号过滤历史，否则会漏报重复发布。首次发布传已确认的空数组。分页不完整或读取失败时省略集合，执行器按缺少事实阻断。
- 按 `X.Y` 区分版本线，候选必须高于同线全部历史记录。依次比较补丁号、阶段（alpha → beta → rc → 正式版）、阶段内序号。允许跳号和跳阶段。数字按位数和字典序比较，避免精度损失。历史无需排序，原清单保持不变。

| 原因                                | 处理                                               |
| ----------------------------------- | -------------------------------------------------- |
| `version.prefix`、`version.invalid` | 核对短名的前缀和版本格式。                         |
| `version.mismatch`                  | 核对发布版本与标签是否一致。                       |
| `version.history`                   | 修正格式不合法的历史数据，包括其他版本线的记录。   |
| `version.duplicate`                 | 候选已存在。即使有更高的历史版本，也优先提示重复。 |
| `version.regression`                | 候选低于同线已有版本。                             |

报告只给出固定提示，不回显标签和历史数据。[使用示例](../../README.zh-CN.md#检查候选版本)演示并行维护和两种拒绝结果。

## A06 标签检查

`@janus/rules` 导出 `tagRule`（`JANUS-TAG-001`），适用于 `tag` 和 `release`。开关为 `checks.tag`，Standard、Strict 默认开启，Minimal 默认关闭。A06 与 A05 共用候选版本解析，即使关闭 A05，也会检查标签前缀、版本格式和发布版本一致性。A06 不读取 `facts.versions`，重复和回退由 A05 判定。

| 检查       | 要求                                                                                    | 失败原因                                                |
| ---------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 候选版本   | 使用与 [A05](#a05-版本检查) 相同的短名和版本字段                                        | `version.prefix`、`version.invalid`、`version.mismatch` |
| 标签类型   | `tag.annotated` 必须是布尔值 `true`                                                     | `tag.annotation`                                        |
| 正式版     | `target.name` 必须与 `branches.production` 完全相同，包括已合入的热修复所对应的正式发布 | `tag.production`                                        |
| 预发布     | `target.name` 必须为同版本的 `release/X.Y.Z`，去掉阶段和序号                            | `tag.prerelease`                                        |
| 提交格式   | `target.sha` 和 `tag.commitSha` 均为完整的 40 或 64 位十六进制字符串，拒绝全零          | `tag.invalidSha`                                        |
| 提交一致性 | 两个提交 ID 忽略十六进制字母大小写后完全相等                                            | `tag.commit`                                            |

适配器应从可信仓库独立固定目标分支和候选提交，再核对标签对象类型并解引用到最终提交。不可把标签对象 ID 当成提交 ID，也不能用标签提交反填可信目标。读取失败或无法确定来源时须阻断。规则只能检查传入的快照，无法独立证明分支历史、标签创建者或签名。报告不回显标签名、分支名及提交 ID。

## A07 文件检查

`@janus/rules` 导出 `fileRules`。使用 `new RuleRegistry([...fileRules])` 一次登记四条规则。它们只处理 PR，共用可信目标配置中的 `checks.files` 开关。每条规则独立报告结果，路径、文件内容和冲突标签不会进入报告。

| 规则                                    | 依赖           | 处理方式                                                                                                                                           |
| --------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JANUS-REPO-001` · `sensitivePathRule`  | files          | 检查内置敏感文件和[配置的敏感路径](configuration.md#敏感路径)。重命名时同时检查新旧路径。                                                          |
| `JANUS-REPO-002` · `conflictMarkerRule` | files          | 扫描完整候选文本。行首连续至少七个同类的 `<`、`>` 或 `\|` 后接空格、制表符或行尾时阻断。兼容 BOM 和 CRLF。单独的等号行可用作 Markdown 标题下划线。 |
| `JANUS-REPO-003` · `pathCaseRule`       | files、tree    | 核对变更路径与树的一致性，逐段检查同名文件、目录拼写和文件与目录冲突。仅修改大小写且旧路径已消失时允许。                                           |
| `JANUS-REPO-004` · `placeholderRule`    | tree、versions | 仅允许首次发布前在空子目录中使用零字节 `.gitkeep`。真实文件或子目录占位都会使上级占位失效。有已发布版本（含预发布）后禁止占位。                    |

### 适配器输入

- `facts.files` 是完整变更清单。每项提供仓库相对路径 `path`，重命名还需 `previousPath`。文本提供完整的 `content`，`kind` 可省略或为 `text`。已确认的二进制或删除项分别使用 `binary`、`removed`，不传文本。不允许用差异片段代替全文。
- `facts.tree` 列出候选提交下全部受跟踪文件（含未修改文件），不单列目录。每项包含 `path`，占位文件还需要字节数 `size`。路径比较使用 Unicode NFC 和小写形式，保留原始拼写用于冲突判断。
- `facts.versions` 列出已有发布版本。首次发布前传已核实的空数组。首次发布候选的占位清理由 [A08](#a08-发布检查) 把关。
- 路径不能使用绝对路径、反斜杠、控制字符、空段或点路径段。缺少必需集合时执行器阻断。适配器发现读取失败、清单截断或分页不全时须报告缺失，不得伪装成空集合或二进制文件。规则不自行读取文件或执行候选代码。

## A08 发布检查

发布候选使用 `@janus/rules` 的 `checkRelease(input)`。它只接受 `release` 事件，其他事件抛出 `JANUS-ERR-INPUT-002`。该入口固定执行 A05、A06 和下面两项 A08 规则，返回完整的 `RuleResult[]` 供 `renderReports` 或 `aggregateResults` 汇总。不得筛选结果后再判断能否发布。

| 编号                                      | 输入                             | 判定                                                                                                                                                                                  |
| ----------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JANUS-RELEASE-001` · `releaseFilesRule`  | `tree`                           | 路径合法且唯一，根目录有非空的 `CHANGELOG.md` 和 `LICENSE`，`.github/workflows/` 下至少有一个直属非空的 `.yml` 或 `.yaml` 文件。所有发布均禁止任何大小写的 `.gitkeep`，含首次预发布。 |
| `JANUS-RELEASE-002` · `releaseChecksRule` | `requiredChecks`、`checkResults` | 每个必需名称恰好对应同一候选提交的一条成功结果。清单为空、缺项、重复、多余、提交不符或状态不成功均阻断。                                                                              |
| `JANUS-RELEASE-003` · 完整性诊断          | 四项执行结果                     | 任一项跳过或警告时，保留原始记录并追加失败，避免通用聚合器将部分通过判为放行。原有失败和引擎故障直接阻断。                                                                            |

两条独立规则均仅处理 `release`，由 `checks.release` 控制。可单独运行以排查问题。完整检查要求 `checks.version`、`checks.tag` 和 `checks.release` 全部启用。Minimal 默认无法通过完整检查。

### 发布输入

- `facts.tree` 为候选提交的完整文件树，必需文件的 `size` 为正的安全整数，单位为字节。此处只检查结构。空目录、产物、许可内容、变更日志版本条目及工作流语义需另行核对。
- `facts.requiredChecks` 为非空的可信名称清单，来自维护者核定的目标策略，不能从已返回结果反推。名称大小写敏感，不允许控制字符、空名称和首尾空白。
- `facts.checkResults` 为 `ReleaseCheck[]`，每项提供 `name`、`commitSha` 和 `status`。适配器须核实来源、选取每项最终有效结果，只传必需项。提交必须与独立固定的 `target.sha` 完整匹配。仅 `passed` 通过，`failed`、`warning`、`pending`、`skipped`、`cancelled` 和未知状态均阻断。
- 所有清单读取失败、分页不全或来源无法核实时，省略对应集合并阻断。报告只提供固定诊断。实际接入见 [J06](../planning/milestones/J06.md)，本地验证见[使用示例](../../README.zh-CN.md#检查发布条件)。

## 结果聚合

将一次 `executeRules` 返回的完整列表交给 `aggregateResults`。返回的只读 `ResultSummary` 包含总数 `total`、四种状态的计数 `counts`、整体状态 `status` 和放行标志 `canProceed`。汇总与规则排列顺序无关，按下表从上往下取首个符合条件的结论。

| 条件           | status    | canProceed |
| -------------- | --------- | ---------- |
| 存在失败       | `failed`  | `false`    |
| 存在警告       | `warning` | `true`     |
| 存在通过       | `passed`  | `true`     |
| 所有规则均跳过 | `skipped` | `false`    |

每条失败只计一次。带有 `error` 的失败计入 `engineFailures`，其他失败计入 `policyFailures`，两者之和等于 `counts.failed`。例如，三条规则分别判定标题违规、缺少文件清单和通过时，汇总为两条失败、一条通过，两类失败各一条。汇总不保留原始输入与诊断文本。

空列表、无效状态、缺少必要原因或错误元数据与状态冲突会抛出 `JanusError`（`JANUS-ERR-INPUT-004`）。同一规则 ID 多次出现时抛出 `JANUS-ERR-INPUT-005`。调用方须传入完整结果，不应先筛掉失败或跳过项。聚合器本身无法从部分列表推断缺少哪些规则。

```ts
import { aggregateResults, executeRules } from '@janus/core';

const results = executeRules(registry, input);
const summary = aggregateResults(results);
```

## 报告输出

`@janus/reporter` 的 `renderReports(results)` 接收一次执行的完整结果，调用一次 `aggregateResults`，返回只读的 `summary`、`consoleText` 和 `markdown`。两种文本均显示整体判定、状态计数、失败分类与逐条明细，保留执行顺序。全部跳过时明确说明阻断原因。输入无效时沿用核心包的 `JanusError`。

报告只展示通过校验的规则 ID、状态、错误编号、固定诊断和已知事实名称。自由文本字段（包括 `actual`、`expected`、`suggestion` 及未知原因键）不进入报告，避免泄露原始输入或破坏日志和表格结构。业务规则尚无专属诊断时使用通用提示。报告包不读取环境变量，也不写入终端、文件或 GitHub。

### 中英文诊断

`renderReports(results, locale)` 和 `formatDiagnostic(code, locale)` 共享 `ReportLocale` 类型。选用 `en` 或 `zh-CN`，省略时使用英文。JavaScript 调用方传入未支持的语言时回退到英文。每次调用独立选择语言，不读取系统设置。

报告按语言展示判定、统计、表头、状态、缺失数据和处理建议。规则 ID、错误编号、顺序以及 `summary` 的机器可读字段保持一致。调用方应读取 `summary.canProceed`，不解析展示文本。

若注册或预检阶段已经抛出 `JanusError`，可用 `formatDiagnostic(error.code, 'zh-CN')` 取得提示。函数只返回诊断文本，调用方另行保留原始编号并阻断检查。未知编号仅返回通用提示。新增核心错误编号时，必须同时为两种语言补齐文本，类型检查会验证目录完整性。

## 错误分类与稳定编号

`@janus/core` 导出只读目录 `JANUS_ERRORS`。编号采用 `JANUS-ERR-分类-三位序号`，与规则 ID 分开。已发布编号保持原义，新增错误使用新编号。调用方按编号判断，英文消息可以调整。

| 分类      | 编号与含义                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CONFIG    | 001 配置对象无效，002 启用清单无效，003 清单重复，004 引用未知规则，005 YAML 无效或使用不支持的语法，006 配置超出大小限制，007 配置不符合契约，008 目标配置读取失败，009 调用方配置输入无效 |
| CONFIG    | 010 至 018 [生效配置的格式与规则冲突](configuration.md#格式与规则冲突校验)                                                                                                                  |
| CONFIG    | 019 [配置文件格式版本不受支持](configuration.md#配置版本兼容性)                                                                                                                             |
| INPUT     | 001 仓库 ID 无效，002 事件类型无效，003 缺少必需集合或集合类型错误，004 结果列表为空或数据无效，005 结果中的规则 ID 重复                                                                    |
| REGISTRY  | 001 定义无效，002 规则 ID 无效，003 规则 ID 重复，004 事件范围无效，005 依赖事实声明无效，006 执行时注册表为空                                                                              |
| EXECUTION | 001 判断结果无效或为异步结果，002 规则执行抛出异常                                                                                                                                          |

注册或预检失败时，捕获 `JanusError` 并读取 `code`、`category`。例如 `error.code === JANUS_ERRORS.unknownRule.code` 表示启用清单引用了未注册的规则，应检查配置和注册表。

执行中，缺少事实、判断格式错误和执行异常在对应的 `RuleResult.error` 中提供同样的两项信息，保留规则 `id` 和 `reason`。例如，缺少文件清单时，`result.error?.code` 为 `JANUS-ERR-INPUT-003`，`result.missingFacts` 包含 `files`。执行器不会将规则抛出的异常原文写入结果。

规则正常运行后判定违规时仍为 `failed`，没有 `error` 字段。调用方应通过 `status` 判断是否失败，再通过 `error` 区分引擎故障与策略违规。
