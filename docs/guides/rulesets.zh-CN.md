# 导入 Janus 仓库规则集

[English](rulesets.md) · [接入复用工作流](../../README.zh-CN.md#调用复用工作流)

根据仓库所有者选择**一套九份文件**。随仓库提供的两套文件默认禁用，三个角色都指定 Vestigor。启用前逐项核实身份。组织名下的仓库也在单个仓库的设置页面导入。

| 仓库归属 | 文件                                        | 授权对象                                           |
| -------- | ------------------------------------------- | -------------------------------------------------- |
| 个人     | [personal](../../rulesets/personal)         | 仓库所有者本人担任三个角色。                       |
| 组织     | [organization](../../rulesets/organization) | 分别指定已核实身份且具备对应仓库权限的组织所有者。 |

## 1. 运行离线示例

使用独立的 Janus 克隆，准备 Node.js 24 和 npm。示例使用合成 ID，不写入 GitHub。

```sh
npm ci --ignore-scripts
npx --no-install vitest run tests/integration/ruleset-example.test.ts
```

测试读取[分支与标签配置](../../examples/rulesets/janus.yml)和[主体示例](../../examples/rulesets/ruleset-bindings.yml)。示例的生产分支为 `stable`，标签前缀为 `rel-`。组织有两名所有者，一人合并 PR，另一人管理发布分支和创建标签。不要把示例 ID 用于实际授权。

## 2. 准备目标仓库

1. 确认能够管理 [GitHub 仓库规则集](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository)。记录现有规则、绕过名单、必需检查及有权恢复设置的维护者。限制分支创建前先建好两个长期分支。
2. 在 Janus 克隆中调整[策略输入](../../.github/janus.yml)，使其与目标仓库的可信配置一致。用 Standard 或 Strict 开启八组检查。同步核对调用方工作流的 PR 目标、来源判断、作业名称、标签过滤条件和发布变量。示例的 `stable` 对应 `janus-branch-policy-stable`，文件名仍为 `protect-master.json`。
3. 分别通过指向两个长期分支的合法 PR，确认目标分支来源检查、`janus-governance`、`janus-quality` 均有预期应用报告的成功记录。单独调用复用工作流无法提供全部三个名称，参照 [Janus CI](../../.github/workflows/ci.yml) 核对调用方。未出现的检查暂不设为必需。
4. 修改[主体绑定](../../configs/ruleset-bindings.yml)，两组配置都要有效。通过[用户记录](https://docs.github.com/en/rest/users/users#get-a-user)核对登录名和数字用户 ID，另行确认所有者资格。`actionsAppId` 取自可信检查记录的 `app.id`，不能填运行 ID 或安装 ID。`roles.merge`、`roles.release` 和 `roles.tag` 分别填写不带 `@` 的登录名。

## 3. 生成并核对

```sh
npm run generate:rulesets
npm run check:rulesets
git diff -- rulesets
git status --short -- rulesets
```

生成命令同时处理两个本地目录，重复生成应显示改动 0 份。校验命令比对当前输入和文件，无法证明线上成员资格或仓库权限。一起审阅输入和输出差异，发现异常先核对原因，再重新生成。

## 4. 导入和启用

进入 **Settings → Rules → Rulesets → New ruleset → Import a ruleset**，[每次导入一份 JSON](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository#importing-a-ruleset)。逐项复核时保持 Disabled。已有同用途规则时，优先对照原规则调整，避免重复叠加。

| 文件                                                   | 核对内容                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `protect-master`、`protect-develop`                    | 两者均要求 PR、解决讨论及三项检查。生产分支要求同步最新目标且只允许 Merge，整合分支还允许 Squash。 |
| `restrict-branch-names`、`restrict-tag-names`          | 限制创建，只排除单层短期分支及指定前缀的标签。长期分支保留创建限制。                               |
| `protect-release-history`、`protect-tag-history`       | 禁止强推发布及热修复分支，禁止更新和删除版本标签。                                                 |
| `restrict-release-management`、`restrict-tag-creation` | 分别只为发布分支管理者和标签创建者设置 **Always allow**。                                          |
| `restrict-merge`                                       | 对两个长期分支限制更新，只为指定合并人设置 **For pull requests only**。最后启用。                  |

其余六条绕过名单留空。保存后重新打开，确认用户、应用和目标均正确。主体缺失、模式不符或选项不可用时暂停启用，不能改用管理员角色或 `Exempt`。先启用保护规则，再启用创建与管理限制。不要为了测试导入而移除现有保护。

## 5. 验收与恢复

验证普通任务 PR 可以进入整合分支，整合分支直达生产分支的 PR 被拒绝。拒绝用例不要合并。正常合并时先满足其他所有要求，仅绕过 `restrict-merge` 的更新限制。在 **Rule Insights** 按分支、操作人和时间筛选，展开绕过记录，保存 PR 链接、提交和命中的规则。直推和标签测试应在可丢弃的测试仓库中进行。

合法 PR 被阻断时，先对照已保存的设置核查检查名称、来源、用户和目标。由有权限的维护者恢复受影响规则上次可用的设置，再复测允许与拒绝场景。保留版本标签和无关保护。
