# 只读 GitHub 事件适配器

内部包 `@janus/github` 的 `readGitHubInput(context, token?)` 返回 `Promise<JanusInput<ResolvedConfig>>`。调用方负责读取 Actions 上下文，传入经过核实的目标和权限。适配器不读取工作目录、环境变量或 Git 凭据，不执行候选脚本。参见[调用示例](../../README.zh-CN.md#读取-github-事件)及[模拟测试](../../packages/github/tests/adapter.test.ts)。

## 输入与信任边界

- `repository` 来自可信运行环境，包含十进制字符串 `id` 和 `fullName`。适配器核对事件和 API 的仓库身份。外部 JSON 数字仅接受安全整数，超出范围的 ID 应由上游无损解析为字符串。
- `payload` 是 GitHub 原始事件对象。不得将候选脚本输出或 PR 正文当成事件。不要记录令牌、完整上下文、文件内容或原始异常。
- 推送及发布必须另传 `target: { repository, name, sha }`。调用方独立核实可信分支和完整提交，禁止从标签或推送的候选 SHA 反填。适配器不证明分支历史或签名。
- 按 `target.sha` 固定提交和递归树。仅在完整树确认缺少 `.github/janus.yml` 时使用默认配置。配置必须是普通文件，最多 64 KiB。拒绝配置符号链接、目录、截断树、错误对象和不完整内容。
- 可选 `facts` 为集合键清单。默认按目标配置和事件范围收集。仅检查来源时传 `[]`。省略规则所需集合会阻断该规则，不能用来跳过必需项。

| 事件           | 读取与转换                                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull_request` | 使用 base 的可信配置、head 的候选树和两端仓库 ID。对照读取前后的 PR 快照，核验标题、分支、仓库及提交。按需读取完整提交和文件列表，保留重命名前后的路径。通过上游仓库读取候选 Git 对象，无法读取时阻断。 |
| `push`         | 仅接受非删除的分支或标签。分支取 `refs/heads/` 后的短名。标签按完整引用读取并解引用到提交，校对 `after`，拒绝循环或超过八层的标签对象。轻量标签交给 A06 拒绝。                                          |
| `release`      | 接受 created、published、prereleased、released。按可信配置前缀从标签短名提取版本。发布历史不计草稿、其他前缀和当前发布 ID，同版本的其他发布仍会参与检查。用 `checkRelease` 做完整汇总。                 |

发布的 `requiredChecks` 由可信策略独立提供，如 `[{ name: 'quality', appId: '123' }]`。读取候选提交的最新 Check Runs，按名称和应用 ID 筛选，再核对提交。重复或冲突时丢弃整个结果集合。只有完成且结论为 success 的运行映射为 passed。未返回的必需项由 A08 阻断。应用 ID 不能区分同一应用下的不同工作流，维护者仍须保护工作流并保证必需检查名称唯一。当前未读取旧版 Commit Status。

## 限制与错误

仅向 `https://api.github.com` 发送 GET，不跟随重定向或事件内的 URL。每次请求超时 30 秒，每页 100 条，最多 100 页。仓库内容用 `contents: read`，PR 追加 `pull-requests: read`，读取检查结果追加 `checks: read`。调用方只提供实际所需权限。

- [PR 列表接口](https://docs.github.com/en/rest/pulls/pulls)最多读取 250 条提交、3000 个文件。核对数量并拒绝重复。遵循[分页标记](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api)在固定端点生成下一页路径。
- 使用[递归树](https://docs.github.com/en/rest/git/trees)和[完整 Blob](https://docs.github.com/en/rest/git/blobs)，不依赖补丁。单个变更文件上限 4 MiB，每个 PR 合计 32 MiB。文本按 UTF-8 严格解码，含零字节的内容按二进制处理，检测到带 UTF-16 字节序标记的零字节内容则阻断。变更的子模块无法作为文件读取。大小限制和页数上限是本地策略。
- [附注标签](https://docs.github.com/en/rest/git/tags)、[发布历史](https://docs.github.com/en/rest/releases/releases)和[检查结果](https://docs.github.com/en/rest/checks/runs)使用不同端点。历史依据 GitHub Releases，不包含尚未发布的裸标签。
- 无法确认事件或可信快照时抛出 `JANUS-ERR-INPUT-006`，配置错误保留现有专用编号。读取单项事实失败时不返回部分列表，省略对应集合，由执行器报告 `JANUS-ERR-INPUT-003`。调用方应阻断异常，使用 `formatDiagnostic` 给出固定提示。

[架构](overview.md) · [规则引擎](rule-engine.md) · [安全边界](security.md)
