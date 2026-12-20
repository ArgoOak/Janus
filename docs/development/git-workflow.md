# Git 工作流

默认分支选用 `develop`。维护者管理上游分支，外部贡献者通过 Fork 提交 PR。初始化后的长期分支禁止直接推送、强推和删除，所有者也通过 PR 合并。每次本地提交、远程推送需分别确认。

| 来源                                                       | 创建起点约定 | PR 目标                                  |
| ---------------------------------------------------------- | ------------ | ---------------------------------------- |
| feature、fix、refactor、docs、test、perf、build、ci、chore | develop      | develop                                  |
| spike                                                      | develop      | 只提取成果到普通任务分支                 |
| release                                                    | develop      | master，需要提前同步修正时可合入 develop |
| hotfix                                                     | master       | master，需要提前同步修正时可合入 develop |
| master                                                     | 长期保留     | 发布后向 develop 同步                    |
| develop                                                    | 长期保留     | 不直接合入 master                        |

普通任务使用 `类型/任务名`，仅小写 ASCII 字母、数字、单个连字符分隔，不以连字符开头或结束。全名最多 100 字符。例：`feature/branch-policy`。发布分支使用 `release/1.2.0` 或 `hotfix/1.2.1`。禁止额外的用户名层。创建起点由开发者核对。仅同仓库的发布或热修复分支可以进入 master，Fork 仅可使用普通任务分支向 develop 投稿。

PR 标题遵循 Conventional Commits，范围可选，允许破坏性变更标记和中英文描述，最长 100 字符。类型为 feat、fix、docs、style、refactor、perf、test、build、ci、chore、revert、release、hotfix。普通任务用 Squash，发布、热修复与长期分支同步使用 Merge Commit。默认 Relaxed 只提示提交信息问题，Strict 检查每个提交。

先核对 `git status -sb` 和 `git diff`。获得相应授权后仅暂存本次范围，复核 `git diff --cached --name-status` 与 `git diff --cached --check`。遵守[操作授权](../../AGENTS.md)。

## 评审与合并

Janus 使用 [CODEOWNERS](../../.github/CODEOWNERS) 请求 `@Vestigor` 评审他人的非草稿 PR。该文件须已存在于 PR 目标分支。首次引入文件的 PR 由维护者手动检查。

单人维护阶段要求 0 人批准。自动请求评审不授予合并权限。合并人必须具备仓库写权限，并列入 [`restrict-merge` 的仅限 PR 绕过名单](bootstrap.md#绕过权限与记录)。Janus 仅指定 `@Vestigor`。

合并前核对三项必需检查均由 GitHub Actions 报告成功。

- [目标分支来源校验](bootstrap.md#pr-来源校验)按目标选择 `janus-branch-policy-develop` 或 `janus-branch-policy-master`。
- `janus-governance` 确认 PR 治理流程通过。
- `janus-quality` 确认来源、治理及工程检查全部通过。

检查缺失时暂停合并，先核对目标分支、检查名称、来源和运行提交。解决全部讨论并满足目标分支的其他要求后再合并。若页面提示手动绕过，仅在确认唯一需绕过的条目是 `restrict-merge` 的更新限制时操作。不得绕过其他保护。合并后核对 Rule Insights。
