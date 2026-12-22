# VIBE 跨项目与外部项目 Issue 反馈规范

* 版本: V1.8.3
* 状态: 正式规范（按需读取）

## 概述与触发时机
在项目实际研发、自动化断言与跨项目协作过程中，若 AI 或员工发现以下情况，应向全局公共中心发起跨项目 Issue：
1. **公共工具 Bug**：`VIBE_BIN` 中的脚本（如 `vibe-check`、`vibe-combine`、`vibe-update` 等）在特定环境下的解析或兼容异常。
2. **核心规范缺陷**：`AI_Readme.md` 协议漏洞、二义性表述或流程缺失。
3. **公共技能异常**：`VIBE_SKILL_LIBRARY` 中通用技能报错、API 失效或上游模型变更导致的行为退化。
4. **跨项目治理建议**：经多个项目验证的高价值架构规范提议。
5. **外部项目依赖缺陷与断言报错（跨项目挂号工单）**：断言 Agent、测试探针或分析工具在排查、审计时，若断言失败根因属于外部协同项目（如上游 Mod、下游 Web 工具、格式导出器、配套子模组等），应使用 `TargetProject` 明确指定目标归属进行结构化留痕与举证。

> [!IMPORTANT]
> **人类中枢统筹准则**：所有工单均为本机纯离线落盘，绝无任何自动跨网络、跨进程投送行为。工单本质是向人类总指挥提报的看板挂号信。对于外部他人工程（如开源作者原版 Mod）或未纳管本机工程，统一由人类总管统筹接管（由人类决定去外部社区反馈、或指示本机编写 Mixin/兼容层绕过），严禁 Agent 假定外部会自动闭环而放弃当前任务的处理。
> **严禁直接写入与手工搬运**：AI 禁止在 `VIBE_ISSUE` 目录下手工创建文件、修改 `index.md` 或直接拖动/移动 Issue 文件。提交必须走 `vibe-issue push`，状态变更与归档必须走 `vibe-issue status` / `vibe-issue resolve`。
> **主动闭环准则**：谁解决、谁闭环。任何员工在项目中修复或落实了某个 Issue，必须在任务收尾前主动调用 `vibe-issue resolve` 变更状态并写明结论。
> **脱敏准则**：严禁在 Issue 中携带商业机密、私有源码或 `KEY/` 密钥。

## 请求结构体契约 (`IssueRequest`)

AI 在发起 Issue 时，以如下类为容器组装数据（支持写入临时 `.toml` 或 `.json` 文件）：

```csharp
/// <summary> 跨项目与外部项目公共 Issue 请求结构体 </summary>
public class IssueRequest {
    /// <summary> Issue 简短主题/动宾短语 </summary>
    public string Title { get; set; }
    /// <summary> 目标作用域: Framework (框架级) / Project (业务项目级) </summary>
    public string Scope { get; set; }
    /// <summary> 目标项目 Id（向外部项目派发工单时必填，如 MillenaireJEI；未填则默认为本机项目） </summary>
    public string TargetProject { get; set; }
    /// <summary> 目标组件: VIBE_BIN / VIBE_HOME / VIBE_SKILL_LIBRARY / AI_Readme / Mod / Web / Other </summary>
    public string TargetComponent { get; set; }
    /// <summary> 类型: Bug / Proposal / Question / Security </summary>
    public string Category { get; set; }
    /// <summary> 提出项目的规范 Id 或路径（可选，留空由工具自动检测当前工作区） </summary>
    public string SourceProject { get; set; }
    /// <summary> 提出员工信息（可选，留空由工具自动解析 MemberRegistration.md） </summary>
    public string Reporter { get; set; }
    /// <summary> 现象描述、触发场景与上下文背景 </summary>
    public string Problem { get; set; }
    /// <summary> 事实证据、控制台输出或探针排查记录 </summary>
    public string Evidence { get; set; }
    /// <summary> 建议的改进方案或期望的行为 </summary>
    public string ProposedSolution { get; set; }
}
```

## 提交方式

### 方式 1：结构体文件推送（推荐，尤其实用于断言 Agent 派发外部项目工单）
在员工私有目录中创建请求文件，例如 `{员工号}/my_issue.toml`：
```toml
Title = "请求 MillenaireJEI 导出隐式掉落与生物目标数据"
Scope = "Project"
TargetProject = "MillenaireJEI" # 明确指定接收工单的外部项目 Id
TargetComponent = "Mod"
Category = "Proposal"

Problem = """
外部分析工具与生产树引擎当前缺少 SpotGatheringGoal 链条与隐式掉落数据。
"""

Evidence = """
检查 MillenaireJeiCommands.java 发现 exportEncyclopedia 仅输出 3 个基础章节。
"""

ProposedSolution = """
在 /milljeimm export encyclopedia 中扩展结构化 Dual-Tag 导出段。
"""
```
然后调用命令推送：
```powershell
vibe-issue push -File "WorkSpaceOfAI/{员工号}/my_issue.toml"
```

### 方式 2：参数直接推送（向外部项目快速派发）
```powershell
# 向外部项目派发
vibe-issue push -Title "修复建筑方块映射空配置重置" -TargetProject "MillenaireCostomBuildingBlockMapping" -Component "Mod" -Category "Bug" -Problem "global.json为空时报错导致静态默认值清空" -Solution "先解析至临时Map再原子替换"

# 向框架基建派发
vibe-issue push -Title "vibe-check对无BOM编码的兼容性优化" -Scope "Framework" -Component "VIBE_BIN" -Category "Bug" -Problem "特定换行符解析抛错" -Solution "使用数组包裹强制转换"
```

## 状态变更与主动闭环约束

1. **谁解决、谁闭环**：任何员工只要在自身项目或目标项目中解决了某个 Issue 的问题或需求，**必须主动负责闭环其状态**，不得以“留给人类用户或原提出者验收”为由将其长期搁置在 `Active` 状态。
2. **接手先标记**：开始排查或实施耗时较长的 Issue 时，应立即调用 `vibe-issue status <ID> In-Progress -Note "<接手说明>"`，避免多项目重复处理。
3. **解决即归档**：完成修改并自测通过后，在向本项目的 `WorkRecordAI.toml` 写入最终决策之前，必须立即执行 `vibe-issue resolve <ID> -Note "<简要结论与验证结果>"`。命令会自动同步修改文件内部 `Status`、`## 4. Resolution` 结论段、`index.md` 索引表状态并将文件移入对应级别的 `Resolved/`。
4. **严禁仅做物理移动**：禁止只用文件移动命令将 `.md` 文件挪入 `Resolved/` 目录，否则会导致 `index.md` 与文档内部状态字面不一致。若发现存在历史撕裂文件，可重新执行一次 `vibe-issue resolve <ID> -Note "<补记结论>"` 进行对齐修复。

## 工具管理命令
* **列出活动 Issue**（在项目内自动列出本项目的待办入站工单与对外派发工单）：
  ```powershell
  vibe-issue list
  vibe-issue list -All       # 查看全局所有项目与框架的活动工单
  vibe-issue list -Framework # 仅查看框架级活动工单
  ```
* **更新 Issue 状态**（认领处理中 / 恢复活动 / 驳回）：
  ```powershell
  vibe-issue status ISSUE-001 In-Progress -Note "已定位原因，开始在目标仓库修复"
  ```
* **解决归档 Issue**（**解决该 Issue 的 AI 员工或维护者必须主动调用**）：
  ```powershell
  vibe-issue resolve ISSUE-001 -Note "已在目标项目完成修改并验证通过"
  ```
