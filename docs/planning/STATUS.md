# 当前进度

**J09 · 首次发布 · In Progress**

[J00 工程初始化](milestones/J00.md)已完成。合法 PR、非法来源、长期分支直推拦截与两条规则集的必需检查均已核对。同仓库合法发布或热修复进入 master 的正向场景仍待实测。

[J01 核心基础设施](milestones/J01.md) 已随 [PR #12](https://github.com/ArgoOak/Janus/pull/12) 合入 develop。

[J02 配置系统](milestones/J02.md) 已随 [PR #13](https://github.com/ArgoOak/Janus/pull/13) 合入 develop（`06418b7`）。

[J03 分支治理](milestones/J03.md) 已随 [PR #14](https://github.com/ArgoOak/Janus/pull/14) 合入 develop（`c15c519`）。

[J04 提交与仓库治理](milestones/J04.md) 已随 [PR #15](https://github.com/ArgoOak/Janus/pull/15) 合入 develop（`f5e4866`）。

[J05 版本与发布治理](milestones/J05.md) 已随 [PR #16](https://github.com/ArgoOak/Janus/pull/16) 合入 develop（`077f0e4`）。

[J06 Actions 集成](milestones/J06.md) 已随 [PR #17](https://github.com/ArgoOak/Janus/pull/17) 合入 develop（`2b693d9`）。9 项云端检查通过。真实 Fork、取消及版本事件的验收见 [J08](milestones/J08.md)。

[J07 Rulesets](milestones/J07.md) 已随 [PR #18](https://github.com/ArgoOak/Janus/pull/18) 合入 develop（`abbcc36`）。[双语导入指南](../guides/rulesets.zh-CN.md)、配置示例与 18 份默认禁用的 JSON 已合入。

[J08 自身治理验收](milestones/J08.md) 已核对 PR #18 的成功与取消运行。九条规则已启用，两个长期分支各要求三项检查，仓库所有者已核对绕过名单。已串联验证来源、治理和工程质量三项检查。线上证据与待测场景按任务单独记录。离线恢复演练完成。[PR #19](https://github.com/ArgoOak/Janus/pull/19) 九项检查通过并合入 develop（`7a1e10e`），绕过明细仍待核对。

[J09 首次发布](milestones/J09.md) 已提供三种预设的[双语接入示例](../../examples/pull-request/README.zh-CN.md)。已检查源码占位、工作区许可和八份 Action 的[第三方声明](../../THIRD_PARTY_NOTICES.md)。`release/0.1.0` 从 `develop` 的 `463758d` 创建，已整理[双语发布说明](../releases/v0.1.0.md)。进入 `master` 的 PR、创建标签和发布仍待完成。后续在 `0.x` 期间验证实际接入，`v1.0.0` 暂不排期。

每次本地提交和远程推送分别获得明确授权。执行前阅读[开发规则](../../AGENTS.md)和[测试说明](../development/testing.md)。

[路线图](ROADMAP.md) · [任务索引](TASKS.md) · [文档地图](../README.md)
