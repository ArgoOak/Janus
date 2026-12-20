# 配置设计

J02-T001 在内部包 `@janus/config` 中定义配置类型和只读常量。J02-T002 提供 [v1 JSON Schema](../../schemas/janus.schema.json)。J02-T003 提供目标配置读取接口和 YAML 解析器。默认值合并和 GitHub 适配器尚未接入。

## 配置数据模型

- `ConfigFile` 描述经过校验的仓库文件。文件存在时须声明数字 `version: 1`，其余字段以及各组内的字段可省略。文件缺失由加载器单独表示，空对象不能替代缺失文件。
- `AuthorizedInputs` 仅声明报告语言 `locale`。后续合并时须显式检查允许的字段，禁止直接展开调用方对象或使用 PR 头部提交的配置。
- `ResolvedConfig` 写全每一项生效值，供 `JanusInput<ResolvedConfig>` 和 `RuleRegistry<ResolvedConfig>` 使用。只读类型限制编译期写入。外部输入仍应从 `unknown` 开始校验。

| 字段                   | 含义                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`              | 配置格式版本，独立于工具发布版本                                                                                                                        |
| `preset`、`locale`     | 预设名和报告语言（`en` 或 `zh-CN`）                                                                                                                     |
| `branches`             | 生产分支 `production`、整合分支 `integration`、普通任务类型 `taskTypes`、分支名长度上限 `maxLength`                                                     |
| `messages`             | 约定式提交类型 `types`、PR 标题长度上限 `titleMaxLength`、提交检查模式 `commitMode`（`Relaxed` 或 `Strict`）                                            |
| `files.sensitivePaths` | 仓库相对路径列表                                                                                                                                        |
| `tags.prefix`          | 版本标签前缀                                                                                                                                            |
| `checks`               | 各检查组的布尔开关。按 A01 至 A08 依次为 `branchName`、`pullRequestSource`、`pullRequestTitle`、`commitMessage`、`version`、`tag`、`files` 和 `release` |

检查组可以包含多条规则。执行器的启用清单仍使用[规则 ID](rule-engine.md#规则注册表)。下面的 TypeScript 示例展示仓库提供部分字段的写法。

```ts
import type { ConfigFile } from '@janus/config';

const project = {
  version: 1,
  preset: 'Standard',
  locale: 'zh-CN',
  messages: { commitMode: 'Strict' },
} satisfies ConfigFile;
```

## v1 文件校验

契约使用 JSON Schema Draft 2020-12，只描述 `ConfigFile`。最小配置为 `{"version": 1}`。所有对象层级都拒绝未知字段，枚举区分大小写。检查开关只接收布尔值，字符串 `"false"` 无效。

长度上限必须是正的 JavaScript 安全整数。名称、前缀和列表元素须包含非空白字符。列表元素不可重复，任务类型与提交类型列表至少包含一项。项目专属敏感路径列表可以为空。校验时保持输入不变，不自动纠正类型或填充默认值。

通过结构校验后仍需检查分支名格式、路径是否合法以及规则之间的冲突。例如，`branches.production` 和 `branches.integration` 如果相同，结构仍然有效，后续语义校验须拒绝这种组合。

## 目标配置读取与 YAML 校验

`loadTargetConfig(event, read)` 只从规范化事件的 `target` 取得仓库 ID 和完整提交 SHA，向受信任的 `ConfigReader` 传入 `{ repositoryId, sha, path: '.github/janus.yml' }`。同仓库和 Fork PR 使用相同的读取流程。读取器不得从来源分支、当前工作目录或可移动的分支名回退读取。

| 读取结果                                       | 加载行为                                                       |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `{ kind: 'found', text }`                      | 交给 `parseConfigYaml(text)`，成功后返回部分配置 `ConfigFile`  |
| `{ kind: 'missing' }`                          | 仅在确认目标文件不存在时返回 `undefined`，供后续合并选择默认值 |
| 无法核实目标、权限不足、网络异常或返回格式错误 | 阻断并报告读取失败，不能当作文件缺失                           |

`parseConfigYaml` 接受单份 YAML 1.2 文本，按 UTF-8 计最多 64 KiB。适配器也应在读取时限制大小。解析器拒绝重复键、非字符串键、合并键、显式标签、锚点、别名、空字符和解析告警。转为普通对象前限制语法树路径长度为 8（含文档及键值对节点）。随后使用随 Janus 提供的 v1 契约校验，空文件或仅有注释的文件均无效。

失败时抛出 `JanusError`，保留[固定错误编号](rule-engine.md#错误分类与稳定编号)，报告层提供中英文提示。读取器异常、文件正文及解析库的原始错误不进入诊断。未解析的默认值、外部授权输入和仓库配置由后续合并步骤分别处理。

## 预设与合并计划

| 预设     | 用途                                                           |
| -------- | -------------------------------------------------------------- |
| Minimal  | 分支名称和 PR 来源                                             |
| Standard | 默认预设，增加标题、文件、版本及发布检查，提交信息使用 Relaxed |
| Strict   | 逐个检查提交，并严格执行发布条件                               |

按内置值、选定预设、目标提交的配置和授权输入依次合并。只接受白名单输入，禁止使用 PR 内容关闭当前必需检查。缺省配置选择 Standard，文件存在但语法错误、未知字段、无效类型或规则冲突时明确失败。配置带版本号，输出生效值时排除敏感项。

生成规则文件时以一份策略定义为准，区分个人与组织的权限主体。核对规则与已配置的分支名称、检查名称及来源，发现冲突时停止。
