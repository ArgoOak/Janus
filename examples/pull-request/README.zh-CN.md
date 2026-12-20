# 为拉取请求接入 Janus

[English](README.md) · [Janus](../../README.zh-CN.md)

**只选一行**，复制对应的两个文件。首次试用建议选择 Standard。它会提示提交信息格式问题，允许其他检查均通过的 PR 继续合并。

| 预设     | 复制到 `.github/janus.yml`                 | 复制到 `.github/workflows/janus.yml` | PR 检查范围                                |
| -------- | ------------------------------------------ | ------------------------------------ | ------------------------------------------ |
| Minimal  | [minimal.yml](../../configs/minimal.yml)   | [minimal.yml](minimal.yml)           | 分支名和来源                               |
| Standard | [standard.yml](../../configs/standard.yml) | [full.yml](full.yml)                 | 分支名、来源、标题、提交信息（警告）和文件 |
| Strict   | [strict.yml](../../configs/strict.yml)     | [full.yml](full.yml)                 | 与 Standard 相同，提交信息不合规时阻断     |

## 接入

1. 先审阅两个文件和固定引用。示例使用计划发布 `v1.0.0-alpha.1` 前已验证的开发提交。确认调用仓库可以访问工作流及其 Action，保留完整提交 SHA。无需检出候选代码或配置自定义密钥。
2. 按仓库现有评审流程将两个文件合入各个目标分支，已有配置请合并修改。生产和整合分支默认为 `master` 和 `develop`。如使用其他名称，需同步修改配置中的 `branches.production`、`branches.integration` 和工作流的分支过滤条件。
3. 配置生效后再开新的 PR。Janus 从目标提交读取配置，PR 内修改的预设需在合并后才能对后续 PR 生效。Minimal 使用两个独立 Action。完整工作流要求五项检查都明确通过，Minimal 关闭的检查会导致完整工作流拒绝放行。
4. 先验证下表场景，再将 GitHub Actions 提供的 `janus-governance` 设为目标分支的必需检查。已有同名检查时先为新作业取唯一名称。保留工程自身的构建和测试要求，合并前审阅调用工作流的改动。

## 试跑

在测试仓库中只改一个普通文件。拒绝场景验证后关闭 PR，不要合并。

| 输入                                                               | Minimal | Standard   | Strict |
| ------------------------------------------------------------------ | ------- | ---------- | ------ |
| `feature/demo` → `develop`，PR 标题和提交信息均为 `feat: add demo` | 通过    | 通过       | 通过   |
| 保持合法标题，仅将提交信息改为 `add demo`                          | 通过    | 警告，放行 | 阻断   |
| 保持合法提交，仅将 PR 标题改为 `add demo`                          | 通过    | 阻断       | 阻断   |
| `develop` → `master`                                               | 阻断    | 阻断       | 阻断   |

以上示例只处理 PR。限制直接推送还需配置[规则集](../../docs/guides/rulesets.zh-CN.md)，标签和发布事件需另外接入[复用工作流](../../README.zh-CN.md#调用复用工作流)。
