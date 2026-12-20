# 配置设计

J02-T001 在内部包 `@janus/config` 中定义配置类型和只读常量。计划从目标提交读取 `.github/janus.yml`，使用 `schemas/janus.schema.json` 校验。当前尚未接入文件读取、运行时校验或默认值合并。

## 配置数据模型

- `ConfigFile` 描述经过校验的仓库文件。文件存在时须声明数字 `version: 1`，其余字段以及各组内的字段可省略。文件缺失由加载器单独表示，空对象不能替代缺失文件。
- `AuthorizedInputs` 仅声明报告语言 `locale`。后续加载器须显式检查允许的字段，禁止直接展开调用方对象或使用 PR 头部提交的配置。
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

## 预设与合并计划

| 预设     | 用途                                                           |
| -------- | -------------------------------------------------------------- |
| Minimal  | 分支名称和 PR 来源                                             |
| Standard | 默认预设，增加标题、文件、版本及发布检查，提交信息使用 Relaxed |
| Strict   | 逐个检查提交，并严格执行发布条件                               |

按内置值、选定预设、目标提交的配置和授权输入依次合并。只接受白名单输入，禁止使用 PR 内容关闭当前必需检查。缺省配置选择 Standard，文件存在但语法错误、未知字段、无效类型或规则冲突时明确失败。配置带版本号，输出生效值时排除敏感项。

生成规则文件时以一份策略定义为准，区分个人与组织的权限主体。核对规则与已配置的分支名称、检查名称及来源，发现冲突时停止。
