# 当前进度

**J05 · 版本与发布治理 · In Review**

[J00 工程初始化](milestones/J00.md)已完成。合法 PR、非法来源、长期分支直推拦截与两条规则集的必需检查均已核对。同仓库合法发布或热修复进入 master 的正向场景仍待实测。

[J01 核心基础设施](milestones/J01.md) 已随 [PR #12](https://github.com/ArgoOak/Janus/pull/12) 合入 develop。

[J02 配置系统](milestones/J02.md) 已随 [PR #13](https://github.com/ArgoOak/Janus/pull/13) 合入 develop（`06418b7`）。

[J03 分支治理](milestones/J03.md) 已随 [PR #14](https://github.com/ArgoOak/Janus/pull/14) 合入 develop（`c15c519`）。

[J04 提交与仓库治理](milestones/J04.md) 已随 [PR #15](https://github.com/ArgoOak/Janus/pull/15) 合入 develop（`f5e4866`）。

[J05 版本与发布治理](milestones/J05.md) 已完成 T001 和 T002，T003 发布清单及结果聚合已通过本地测试，待 PR 验收。合入后进入 [J06-T001 只读 GitHub 事件适配器](milestones/J06.md)。Janus 自身的 CI 仍使用内联来源校验，可复用 Action 和规则集生成器尚未交付。

每次本地提交和远程推送分别获得明确授权。执行前阅读[开发规则](../../AGENTS.md)和[测试说明](../development/testing.md)。

[路线图](ROADMAP.md) · [任务索引](TASKS.md) · [文档地图](../README.md)
