# 首次启用

## 初始化

1. 本地在尚无提交的 master 完成 J00，运行 [本地检查](testing.md)。向用户报告文件、测试、计划提交信息，等待针对该次提交的明确授权。
2. 获准后创建首个提交，再从同一提交创建 develop。另行核对远端仍为空，说明目标和 CI 影响，取得单独推送许可后上传两个分支。
3. 由维护者在 GitHub 设置默认分支为 develop，核对可见性及 Actions 设置。确认 master 的首次运行成功。

## 基础保护

在长期分支已经存在后启用基础规则。两者均要求 PR、解决讨论、审批数 0、无绕过、禁止强推与删除。master 要求合并前同步最新目标。先确认 GitHub 中 `janus-quality` 的实际来源和成功记录，再设为必需检查。暂不要求未运行过的治理检查。

下表列出 6 条分支规则和 3 条标签规则的预期设置。在管理页面逐一核对绕过名单。

| 规则集                      | 目标和约束                                                          | 绕过主体             |
| --------------------------- | ------------------------------------------------------------------- | -------------------- |
| protect-master              | `master`，仅 PR，合并前同步最新，只允许 Merge                       | 无                   |
| protect-develop             | `develop`，仅 PR，允许 Merge 和 Squash                              | 无                   |
| restrict-branch-names       | 全部分支限制创建，只排除[十二类短期分支](git-workflow.md)的单层模式 | 无                   |
| restrict-release-management | 限制 `release/*` 和 `hotfix/*` 的创建、更新、删除                   | 仅所有者（Exempt）   |
| protect-release-history     | `release/*` 和 `hotfix/*` 禁止强推                                  | 无                   |
| restrict-merge              | `master` 和 `develop` 仅启用 Restrict updates                       | 指定合并人（Exempt） |
| restrict-tag-names          | 所有标签限制创建，只排除 `v*`                                       | 无                   |
| restrict-tag-creation       | 限制 `v*` 的创建                                                    | 仅所有者（Exempt）   |
| protect-tag-history         | 限制 `v*` 的更新和删除                                              | 无                   |

先创建两个长期分支，再启用 `restrict-branch-names`。不要将 `master` 或 `develop` 加入排除列表。该规则只限制创建，不影响已有分支的 PR 更新。发布和热修复分支保留在排除列表中，管理权限由独立规则限制。

在 `restrict-merge` 中只为指定合并人配置 `Exempt`。仅允许 Vestigor 合并时，选择该用户，移除其他豁免主体。合并人还须具备仓库写权限。保持 `protect-master` 和 `protect-develop` 的绕过名单为空，两条规则独立要求 PR、CI 和讨论解决。不要将更新限制与这些保护条件合并到同一规则集。

在 `restrict-release-management` 和 `restrict-tag-creation` 中为指定的所有者设置 `Exempt`。若使用 Organization admin，豁免覆盖全部组织所有者。只授权一人时应选择具体账号。不得将豁免复制到长期分支保护或历史保护规则集。

[Exempt](https://docs.github.com/en/rest/repos/rules) 会跳过该规则集对豁免主体的检查，不生成该规则集的绕过审计条目。[其他规则集仍会生效](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)。所有者可管理发布分支的创建、普通更新和删除，但仍禁止强推。所有者可创建版本标签，已有标签仍禁止移动和删除。

规则集负责前缀和引用操作。完整名称、标签指向和 PR 来源由维护者核对，直至对应的检查完成验收。

## 完整治理

J08 在真实 PR 核实治理检查名称、来源及正反例后，更新已有规则，加入 `janus-governance`。核对拒绝、跳过、取消和正常通过路径。记录界面证据和恢复方式。复用时按目标仓库核对可用权限和检查名称，不直接套用 Janus 自身工程检查。
