# 首次启用

## 初始化

1. 本地在尚无提交的 master 完成 J00，运行 [本地检查](testing.md)。向用户报告文件、测试、计划提交信息，等待针对该次提交的明确授权。
2. 获准后创建首个提交，再从同一提交创建 develop。另行核对远端仍为空，说明目标和 CI 影响，取得单独推送许可后上传两个分支。
3. 由维护者在 GitHub 设置默认分支为 develop，核对可见性及 Actions 设置。确认 master 的首次运行成功。

## 基础保护

在长期分支已经存在后启用基础规则。两者均要求 PR、解决讨论、审批数 0、无绕过、禁止强推与删除。master 要求合并前同步最新目标。先确认 GitHub 中 `janus-quality` 的实际来源和成功记录，再设为必需检查。暂不要求未运行过的治理检查。

下表列出 6 条分支规则和 3 条标签规则的预期设置。在管理页面逐一核对绕过名单。

| 规则集                      | 目标和约束                                                          | 绕过主体                               |
| --------------------------- | ------------------------------------------------------------------- | -------------------------------------- |
| protect-master              | `master`，仅 PR，合并前同步最新，只允许 Merge                       | 无                                     |
| protect-develop             | `develop`，仅 PR，允许 Merge 和 Squash                              | 无                                     |
| restrict-branch-names       | 全部分支限制创建，只排除[十二类短期分支](git-workflow.md)的单层模式 | 无                                     |
| restrict-release-management | 限制 `release/*` 和 `hotfix/*` 的创建、更新、删除                   | 仅指定所有者（Always allow）           |
| protect-release-history     | `release/*` 和 `hotfix/*` 禁止强推                                  | 无                                     |
| restrict-merge              | `master` 和 `develop` 仅启用 Restrict updates                       | 仅指定合并人（For pull requests only） |
| restrict-tag-names          | 所有标签限制创建，只排除 `v*`                                       | 无                                     |
| restrict-tag-creation       | 限制 `v*` 的创建                                                    | 仅指定所有者（Always allow）           |
| protect-tag-history         | 限制 `v*` 的更新和删除                                              | 无                                     |

先创建两个长期分支，再启用 `restrict-branch-names`。不要将 `master` 或 `develop` 加入排除列表。该规则只限制创建，不影响已有分支的 PR 更新。发布和热修复分支保留在排除列表中，管理权限由独立规则限制。

### 绕过权限与记录

在仓库 Settings → Rules → Rulesets 中逐条编辑 Bypass list。Janus 的三处授权均只选择用户 `@Vestigor`，移除其他主体，不增加组织管理员角色。每次修改后保存并重新打开核对。仅在使用受限操作时才预期有绕过记录。

- `restrict-merge` 仅限制更新。指定合并人需要写权限，选择 **For pull requests only**（`pull_request`）。仅在 PR 来源、必需检查和讨论均满足要求，且待绕过项只有这一条更新限制时才确认绕过。保留 PR 链接和合并提交。
- `restrict-release-management` 与 `restrict-tag-creation` 使用 **Always allow**（`always`）。仅授权指定所有者管理发布、热修复分支及创建版本标签。标签规则不支持仅限 PR 的模式。
- 其余六套规则的绕过名单全部留空。[规则集叠加生效](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)，长期分支仍须 PR 和 CI。所有者仍不能强推发布分支、移动或删除版本标签。

为保留绕过记录，显式填写 [bypass_mode](https://docs.github.com/en/rest/repos/rules)，禁止使用跳过评估且不生成绕过审计条目的 `exempt`。首次合法操作后到 [Rule Insights](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/managing-rulesets-for-a-repository#viewing-insights-for-rulesets) 按时间、操作人、引用及结果筛选，展开 Bypass 记录核对具体规则。记录时间、账号、引用、提交和关联 PR 或发布。缺少证据时标记待核实，不额外创建测试标签。

规则集负责前缀和引用操作。完整名称、标签指向和 PR 来源由维护者核对，直至对应的检查完成验收。

## PR 来源校验

1. 用合法任务分支向 develop 提交 PR。确认来源检查与完整治理通过后才启动五项并行任务，核对 `janus-quality` 成功。复核工作流差异后按正常 PR 流程合入。
2. 在 `protect-develop` 的 Required status checks 中保留 `janus-quality`，增加来自 GitHub Actions 的 `janus-branch-policy-develop`。在 `protect-master` 中保留 `janus-quality`，只增加对应的 `janus-branch-policy-master`。分别确认目标检查已有可选的成功记录。若 master 暂无记录，先用本仓库真实的合规发布或热修复 PR 验证，启用后再合并。不要选择非 PR 作业或另一目标的检查。
3. 在 develop 含新工作流后新建或重新打开 `develop → master` 测试 PR，核对运行的提交和工作流版本。预期来源检查失败，完整 PR 复用工作流及五项矩阵任务均未启动，`janus-governance` 和 `janus-quality` 汇总失败，合并被阻止。关闭测试 PR，保留 develop。不要重跑旧提交的检查作为新版本证据。
4. 两条长期分支均须单独验证直接推送被拒绝。每次测试提交和推送均需事先授权，核对远程拒绝原因与分支指针。

两条长期分支均包含新工作流且必需检查生效前，由维护者人工核对来源。工作流随候选变更运行，合并人须复核工作流改动。来源检查不证明分支的创建起点。

## 完整治理

先核对[实际工作流](../../.github/workflows/ci.yml)引用的复用工作流和内部 Action 的完整 SHA 均已在上游可访问。依赖提交须长期保留，不能只依赖即将删除的任务分支。若固定引用仅存在于本次任务分支，合并前需确保这些提交进入长期历史，或先单独合入依赖并更新引用。

在真实 PR 核实检查名称及来源后，分别编辑已有的 `protect-develop` 和 `protect-master`。保留各自的来源检查和 `janus-quality`，添加 `janus-governance`。三项均指定 GitHub Actions 为来源。逐条保存并重新打开核对，避免重复导入同名规则。核对拒绝、跳过、取消和正常通过路径。记录界面证据和恢复方式。复用时按目标仓库核对可用权限和检查名称，不直接套用 Janus 自身工程检查。
