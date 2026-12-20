# 配置设计

J02-T001 在内部包 `@janus/config` 中定义配置类型和只读常量。J02-T002 提供 [v1 JSON Schema](../../schemas/janus.schema.json)。J02-T003 提供目标配置读取接口和 YAML 解析器。J02-T004 将目标提交的配置和授权输入合并为完整配置。[GitHub 适配器](github.md)通过可信目标提交的文件树读取配置。

## 配置数据模型

- `ConfigFile` 描述经过校验的仓库文件。文件存在时须声明数字 `version: 1`，其余字段以及各组内的字段可省略。文件缺失由加载器单独表示，空对象不能替代缺失文件。
- `AuthorizedInputs` 仅声明报告语言 `locale`。合并时检查允许的字段，禁止直接展开调用方对象或使用 PR 头部提交的配置。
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

## 配置版本兼容性

顶层 `version` 只标识文件格式。它独立于 Janus 发布版本、YAML 规范版本和版本检查开关 `checks.version`。当前唯一支持的格式为数字 `1`，由 `@janus/config` 导出常量 `CONFIG_VERSION`。即使关闭版本检查组，也要校验文件格式。

| 情况                                                         | 处理方式                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| 读取器确认目标文件不存在                                     | `loadTargetConfig` 返回 `undefined`，`resolveConfig` 选择默认配置 |
| YAML 无效，例如出现两个 `version` 键                         | 阻断并报告 `JANUS-ERR-CONFIG-005`                                 |
| 文件缺少版本，或版本不是正的安全整数，例如 `"1"`、`0`、`1.5` | 阻断并报告 `JANUS-ERR-CONFIG-007`                                 |
| 版本为 1                                                     | 继续校验 v1 字段。结构不符合契约时报告 `JANUS-ERR-CONFIG-007`     |
| 版本为尚未支持的正安全整数，例如 2                           | 在检查 v1 字段前阻断，报告 `JANUS-ERR-CONFIG-019`                 |

`parseConfigYaml` 与 `resolveConfig` 对配置对象使用相同的版本判断。遇到未支持的版本，选择与文件格式兼容的 Janus，或核对每个字段及预设的含义后再按 v1 契约调整文件。仅改版本号可能改变策略。加载器不会自动降级、改写文件或读取其他提交。

## v1 文件校验

契约使用 JSON Schema Draft 2020-12，只描述 `ConfigFile`。最小配置为 `{"version": 1}`。所有对象层级都拒绝未知字段，枚举区分大小写。检查开关只接收布尔值，字符串 `"false"` 无效。

长度上限必须是正的 JavaScript 安全整数。名称、前缀和列表元素须包含非空白字符。列表元素不可重复，任务类型与提交类型列表至少包含一项。项目专属敏感路径列表可以为空。校验时保持输入不变，不自动纠正类型或填充默认值。

`parseConfigYaml` 只校验单份文件。调用 `resolveConfig` 合并全部来源后，才能检查仓库覆盖项与预设、默认值之间的冲突。

## 目标配置读取与 YAML 校验

`loadTargetConfig(event, read)` 只从规范化事件的 `target` 取得仓库 ID 和完整提交 SHA，向受信任的 `ConfigReader` 传入 `{ repositoryId, sha, path: '.github/janus.yml' }`。同仓库和 Fork PR 使用相同的读取流程。读取器不得从来源分支、当前工作目录或可移动的分支名回退读取。

| 读取结果                                       | 加载行为                                                       |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `{ kind: 'found', text }`                      | 交给 `parseConfigYaml(text)`，成功后返回部分配置 `ConfigFile`  |
| `{ kind: 'missing' }`                          | 仅在确认目标文件不存在时返回 `undefined`，供后续合并选择默认值 |
| 无法核实目标、权限不足、网络异常或返回格式错误 | 阻断并报告读取失败，不能当作文件缺失                           |

`parseConfigYaml` 接受单份 YAML 1.2 文本，按 UTF-8 计最多 64 KiB。适配器也应在读取时限制大小。解析器拒绝重复键、非字符串键、合并键、显式标签、锚点、别名、空字符和解析告警。转为普通对象前限制语法树路径长度为 8（含文档及键值对节点）。随后使用随 Janus 提供的 v1 契约校验，空文件或仅有注释的文件均无效。

失败时抛出 `JanusError`，保留[固定错误编号](rule-engine.md#错误分类与稳定编号)，报告层提供中英文提示。读取器异常、文件正文及解析库的原始错误不进入诊断。

## 默认值与合并顺序

`resolveConfig(file, inputs)` 返回完整的 `ResolvedConfig`。仓库集成应先调用 `loadTargetConfig(event, read)`，把读取结果直接传入。只有明确文件缺失时才传入 `undefined`，不得捕获加载错误后按缺失处理。

1. 内置配置使用格式版本 1、英文报告、`master` 与 `develop`。分支名和 PR 标题长度上限均为 100。版本标签前缀为 `v`，项目专属敏感路径默认为空。普通任务与提交类型沿用 [Git 工作流](../development/git-workflow.md)，实验分支 `spike` 单独处理。
2. 按目标文件指定的预设调整检查组与提交检查模式，未指定时使用 `Standard`。
3. 目标文件只覆盖显式提供的字段。各组按字段合并，保留 `false`。列表整体替换，`sensitivePaths: []` 表示没有额外指定的路径。返回对象、各配置组和列表均已冻结，调用方传入的数组保持独立。
4. 调用方可省略 `inputs`，或仅提供 `locale`。授权输入不能更改预设、分支、路径或开关。非法输入抛出 `JANUS-ERR-CONFIG-009`。

```ts
import { loadTargetConfig, resolveConfig } from '@janus/config';

const file = await loadTargetConfig(event, read);
const effective = resolveConfig(file, { locale: 'zh-CN' });
```

## 三种预设

将 [Minimal](../../configs/minimal.yml)、[Standard](../../configs/standard.yml) 或 [Strict](../../configs/strict.yml) 中的一份作为目标仓库的 `.github/janus.yml`。文件只声明 `version` 和 `preset`，按所用 Janus 版本解析预设。切换已有配置时修改 `preset` 并核对仓库覆盖项，避免覆盖项改变预期效果。

| 检查组       | Minimal | Standard（默认） | Strict     |
| ------------ | ------- | ---------------- | ---------- |
| A01 分支名称 | 开      | 开               | 开         |
| A02 PR 来源  | 开      | 开               | 开         |
| A03 PR 标题  | 关      | 开               | 开         |
| A04 提交信息 | 关      | 开，Relaxed      | 开，Strict |
| A05 版本     | 关      | 开               | 开         |
| A06 标签     | 关      | 开               | 开         |
| A07 文件     | 关      | 开               | 开         |
| A08 发布     | 关      | 开               | 开         |

Minimal 保留 `Relaxed` 作为提交模式，只有显式启用 `checks.commitMessage` 时才使用。Standard 与 Strict 当前仅在提交检查模式上不同。J02 负责解析配置，具体检查由后续规则模块执行。复制模板不会创建 GitHub Rulesets 或启用工作流。

## 格式与规则冲突校验

`resolveConfig` 在返回结果前执行下列检查，发现第一个问题就抛出 `JanusError`。下表中的编号均使用 `JANUS-ERR-CONFIG-` 前缀。错误提示不含原始字段值，不要将完整配置写入日志。

| 编号 | 校验条件                                                                                                                               |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 010  | 长期分支使用 Git 短名。拒绝 `HEAD`、`refs/` 前缀、空路径段、控制字符、非法引用字符等。                                                 |
| 011  | `branches.taskTypes` 只用小写 ASCII 字母、数字和单个内连字符，排除专用类型 `release`、`hotfix`、`spike`。                              |
| 012  | 长期分支不能同名或互为路径前缀，也不能占用普通任务或专用类型的首段。允许 `team/main` 和 `team/next`。                                  |
| 013  | 启用分支名称检查时，长度上限应容纳两个长期分支、每个任务类型加 `/x` 以及 `release/0.0.0`。                                             |
| 014  | `messages.types` 使用与普通任务类型相同的字符格式，允许 `release` 和 `hotfix` 等提交类型。                                             |
| 015  | 启用 PR 标题检查时，每种提交类型都应能写下最短标题，如 `feat: x`。                                                                     |
| 016  | `files.sensitivePaths` 使用仓库相对路径。允许中文、空格和目录末尾的单个斜杠。拒绝盘符、反斜杠、控制字符、空段以及 `.` 或 `..` 路径段。 |
| 017  | `tags.prefix` 拼接 `0.0.0` 后应能构成有效的标签短名。                                                                                  |
| 018  | 合并后至少启用一个检查组。                                                                                                             |

例如，文件只设置 `branches.production: develop` 时，默认整合分支仍为 `develop`，触发 012。选择 Minimal 后同时关闭 `branchName` 和 `pullRequestSource` 会触发 018。只关闭其中一项仍允许执行另一项。

## 规则集与授权主体

[共享策略](../../scripts/ruleset-policy.ts)的 `defineRulesets(file, bindings)` 调用 `resolveConfig`，返回六条分支规则集和三条标签规则集的内存定义。完整工作流要求八个检查组全部启用。分支名、任务前缀和标签前缀来自生效配置。规则集名称是稳定标识，实际目标由 `conditions.ref_name` 指定。长期分支须在启用创建限制前存在。

`bindings` 是维护者独立核实的输入，不在候选 PR 或 `.github/janus.yml` 中解析。

| 字段             | 约束                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scope`、`owner` | `personal` 对应个人所有者登录名，`organization` 对应组织登录名。                                                                                  |
| `owners`         | 已核实的用户记录，含登录名 `login` 和数字用户 ID `id`。个人仓库只接受所有者本人。组织仓库只列出获准管理仓库的组织所有者，不能把组织本身当作用户。 |
| `roles`          | `merge`、`release`、`tag` 各指定一个名单内的登录名。允许同一人担任多项职责。Janus 三项均指定 Vestigor。                                           |
| `actionsAppId`   | 必需检查来源 GitHub Actions 的应用 ID，来自可信检查记录。不要填写工作流运行 ID、安装 ID 或用户 ID。                                               |

登录名忽略大小写。重复登录名、重复 ID、缺失角色、未知字段和非正安全整数 ID 均阻断解析。策略无法离线证明真实的组织成员资格或 ID 归属，维护者须在导入前核对。按 [GitHub Rulesets 接口](https://docs.github.com/en/rest/repos/rules) 只输出指定的 `User` 主体，模式见[绕过权限与记录](../development/bootstrap.md#绕过权限与记录)。

每个长期分支要求目标对应的 `janus-branch-policy-<分支名>`、`janus-governance` 和 `janus-quality`。自定义分支名时须同步核对调用方的触发分支和检查名称。导入前核对各目标的真实成功记录和来源。策略定义本身不启用线上保护。

## 敏感路径

[文件检查](rule-engine.md#a07-文件检查)默认保护任意目录下的 `.env`、`.env.*`（`.env.example` 除外），以及以 `.pem`、`.key`、`.p12` 或 `.pfx` 结尾的文件。允许删除这些内置敏感文件以便清理。检查依据路径，无法判断普通文件内容是否含凭据。

在目标配置中可增加受保护文件和目录。路径按 NFC 和小写形式比较。目录以 `/` 结尾，覆盖所有后代。文件名精确匹配，不展开通配符。额外配置的路径在删除时也受保护，重命名前后的路径都会检查。空列表只清空额外配置。

```yaml
version: 1
files:
  sensitivePaths:
    - private/
    - config/local.json
```
