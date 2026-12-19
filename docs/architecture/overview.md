# 工程架构

J00 建立 npm Workspaces 和 `@janus/core` 的 ESM 入口，提供工程版本与类型声明。下表说明目标边界，实施状态见[任务索引](../planning/TASKS.md)。

| 位置                       | 职责                                  |
| -------------------------- | ------------------------------------- |
| packages/core              | 类型、规则接口、执行器、错误模型      |
| packages/config            | 可信配置加载和校验                    |
| packages/rules             | 分支、提交、版本、文件及发布规则      |
| packages/github            | 事件、权限与只读 API 适配             |
| packages/reporter          | 英文与中文诊断、控制台、运行摘要      |
| actions                    | 八个可单独调用的 JavaScript Action    |
| .github/workflows          | 可复用工作流、Janus 自身治理及工程 CI |
| rulesets、schemas、configs | 个人与组织 JSON、配置契约和预设       |
| examples、tests、scripts   | 接入示例、跨模块测试及构建校验工具    |

数据从适配器进入规则引擎，结果由报告模块输出。规则不依赖 GitHub SDK。新增 CLI 或 GitHub App 需单独立项。模块按需创建，详见 [ADR-0001](../decisions/0001-workspace.md)。
