# 测试与质量

| 命令                 | 目的                                      |
| -------------------- | ----------------------------------------- |
| npm run lint         | 检查源代码及类型相关规则，警告也阻断      |
| npm run format:check | 只读检查格式，主动整理使用 npm run format |
| npm run typecheck    | 严格 TypeScript 检查，不生成文件          |
| npm test             | Vitest 与 V8 行覆盖率，零测试失败         |
| npm run build        | 构建内部工作区，输出 ESM 和类型声明       |
| npm run check        | 按顺序执行以上五项                        |

CI 对 master 推送、面向 master 或 develop 的 PR，以及手动触发执行五项检查，构建作业还导入编译结果。`janus-quality` 汇总矩阵结果，仅成功时通过。工作流静态检查使用 `actionlint .github/workflows/ci.yml`。

行覆盖率目标为整体 90%，核心、规则和配置各 95%，适配器及报告模块各 85%。当前只对已存在的核心包和整体设阈值。J00 校验版本、npm 发布边界和本地 Markdown 链接。后续增加规则正反例、事件契约、配置集成、回归、JSON 及真实仓库验收。模拟结果与云端执行分开记录。
