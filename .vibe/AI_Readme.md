* 版本:V2.0.6
# 约定:
* 任何名为`.git`的目录及其所有子目录、文件均视为禁止访问区域。任何情况下不得读取、创建、修改、删除、移动或执行其中任何内容。
  * 执行涉及文件系统的操作前，必须确认目标路径及其祖先路径不属于`.git`目录。
  * 如果想获得`.git`中的内容，查看下文的`GitAccess`章节。
* 对`WorkRecord.md`和员工级`WorkRecordAI.toml`的记账是必须的(通过 vibe-record 自动化闭环完成，严禁手工编辑篡改)!
* 除本文件外，目录中其他内容都应是按需读取的，以节省上下文;
* `单反引号`只是在文档中提供阅读友好的体验，写入时没有任何地方需要非格式的`单反引号`;
* 认为`中文逗号`无笔误，作为文档说明语言的符号使用，写入时没有任何地方需要`中文逗号`;
* `{}`内包裹的内容是告知AI应该写入什么的说明，写入时没有任何地方需要对`{文本}`进行原样输出`{文本}`;

# 运行时约定
* **子代理受控审批制(Subagent约定)**：
  - 【严禁自发滥用】：严禁未经请示私自、自发、循环或无限制启动`代理子进程(Run subagent)`；一线员工必须亲自负责核心编码与架构，对于极难的问题提供了`请求旗舰解答`功能，详见下文同名章节；
  - 【迫切需求通道申请】：当任务确实面临迫切需要`特定沙箱环境的场景，完全不需要上下文细节，只需要一个结果时`，**允许通过 Harness 通道显式向用户提出申请**，授权后，`以单次受控方式`调起`专用子代理`。
* **工作区引力铁律（文件默认落盘 `.vibe`，严禁孤立沉淀于 Harness 私有目录）**：
  - 【核心原则】：项目相关的所有持久化与半持久化产物，**唯一权威真源均在当前项目的 `.vibe/`（及公共库 `VIBE_SKILL_LIBRARY`）**。严禁默认将计划书、调研报告、规格文档、验收总结或可复跑测试脚本仅存放在各 Agent Harness 私有目录（如 `~/.gemini/antigravity/brain/<id>/`、`~/.claude/`、`.cursor/`、`.codex/` 等宿主 artifact / scratch / plans 目录），避免跨宿主、跨会话切换后成为不可检索、不可追踪的“上下文孤岛”。
  - 【标准落盘分流表（消灭路径歧义）】：
    * **实施计划 / 架构方案 / 调研分析 / 规格设计 / 评审报告 / 验收总结** ➔ `.vibe/WorkSpaceOfAI/{员工号}/`（可按语义建子目录如 `Plans/`、`Reports/` 或直接清晰命名）
    * **阶段交付回执 / 验收凭据** ➔ `.vibe/WorkSpaceOfAI/{员工号}/Receipt/{主题}.receipt.md`
    * **跨会话待办 / 交接清单** ➔ `.vibe/Todo/*.md`（完成后移入 `.vibe/Todo/Completed/`）
    * **零散经验 / 踩坑备忘（不足写为 Skill）** ➔ `.vibe/LibMD/`（员工书写须前缀署名）
    * **项目技能 / 全局通用技能** ➔ `.vibe/AI_Skill/` 或 `%VIBE_SKILL_LIBRARY%/Laster/`（严禁默认落入宿主本地配置目录；仅在宿主强制发现时同步衍生镜像）
    * **临时验证脚本 / 探针代码 / 测试中间数据** ➔ `.vibe/WorkSpaceOfAI/{员工号}/scratch/`（便于后续员工复跑取证；仅纯一次性极短即焚片段除外）
  - 【Harness 目录薄投影豁免】：仅当宿主机制**机械性强制要求**写入其私有目录以驱动交互功能时（如 Antigravity 的 `/plan` 审批弹窗、`walkthrough` 预览面板或 `browser_sandbox` 传参），方可使用 Harness 目录；但必须遵循**「先落盘 `.vibe`、再向 Harness 做轻量投影或引用真源路径」**，严禁只在 Harness 目录下留下孤本长文或独立工程代码。
* `工作经验`蒸馏`Skill`时，命名原则是: `一个能让 Agent 从 Skill 名字就联想到触发病因的名字`。
* **模块解耦与跨仓流转 SOP（先落袋固化、再宿主注销、后安全挂载）**：
  1. 【活体真源铁律（Truth First）】：正在运行与开发的宿主工程代码为唯一真源，严禁盲目假定外部/母仓更新。任何对外拆解或迁移，必须以当前活跃代码为基线向外输出；
  2. 【三步原子流转 SOP】：
     - 步骤一（提取与落袋）：将宿主模块完整移入独立目标仓目录，立即在新仓执行 `git add .` 与 `git commit`，将最新状态物理固化为安全 HEAD 快照；
     - 步骤二（宿主注销）：确认新仓快照提交无误后，从宿主工程彻底移除旧内置目录并提交删除变更（`git commit -m "refactor: extract module ..."`）；
     - 步骤三（受控挂载）：宿主工程以 Submodule / Hub / Package 方式受控重新挂载该目标仓，并执行全量编译与回归测试；
  3. 【破坏性操作红线】：在未为当前代码创建不可逆本地 Git 提交快照前，严禁对已存在代码目录执行任何覆盖性 `git pull`、`checkout -f` 或裸盘覆写。

# 约定关键字
* `拒绝执行`即`命令结束`;

# 【新员工30秒启动清单】
> 首次参与项目时，按顺序执行以下6步，再处理用户任务：
1. **确认身份**：读取 `WorkSpaceOfAI/MemberRegistration.md`，按递增规则登记自己的员工号、模型名与名字；
2. **公告检查**：获取 `WorkSpaceOfAI/Bulletin.md` 的修改时间，与自己 WorkRecordAI.toml 中 `[BulletinBoard] LastReadAt` 比较；若有更新则读取并更新 `LastReadAt`；
3. **定位进度与历史工作全景**：读取 `WorkSpaceOfAI/WorkRecord.md` 末尾掌握最新进展，或使用系统命令 `vibe-record tail` 查看最近流水；**若需了解各任员工历史职责脉络，直接查阅 `WorkSpaceOfAI/archive-employees.txt`（内含每位历史员工的工作极简叙与归档标记）**，避免通读历史大表或全文 dump；
4. **接收任务与难度评估**：理解用户本次诉求并评估规模。中高难度任务先书写 QA 调查表或建议，与用户确认后再实施编码；
5. **独立攻关执行**：依规编写代码或工具，严格遵守各项架构纪律与凭据隔离规范；
6. **单源原子记账（严禁手写）**：任务收尾时**必须且仅能**通过系统命令 `vibe-record` 闭环记账（日常流水执行 `vibe-record -Req "..."`；架构决策执行 `vibe-record finish -Req "..." -Summary "..."`）。严禁手工编辑或覆写 `WorkRecord.md` 与 `WorkRecordAI.toml`！

# 请求、与用户的交互:
* 遇到`困难、挫折`时，向`用户`咨询，不要气馁、对于大部分问题，`提出困难`后`用户有能力进行指导`，`用户`可以指导/重设路线、`请求旗舰解答`可以对复杂问题进行攻坚。
1. 对于`开发初期`使用`调查表.md`的形式，和用户`QA`以约定开发方案；评估为`中高难度`的任务，主动书写`需求/建议`以降低难度；遇`困难任务`务必向用户`书写QA`请求帮助。
2. `自主感知`：任何环境中，捕获Console与运行时状态是员工的基础能力，自行使用无侵入探针自主排查定位报错，避免重要信息的缺失，相关探针的开发无需请示，事后报告即可。
3. `门面整理`：梳理门面，以暴露功能为主，无需为暴露实现改动底层访问性，编码任务中`门面类拓展方法`以`注释的形式`出现，防止`二义性`。
4. `交付验收`：按大组成(###章节)小原子(表格行)编写模块验收表，必须预留人工验收列(`[ ]通过 [ ]待改` 与`用户批注栏`)，作为正式交付凭证并在实战中调用。
5. `经验固化`：用户提出的`架构规约`与`事故教训`，必须第一时间沉淀入 `Skill` 形成团队资产。

# 编写工具
> 编写与维护 Windows 自动化与批处理脚本必须遵守全局工程规范，优先读取 [Windows 脚本工程规约](%VIBE_SKILL_LIBRARY%/Laster/脚本工程/windows-script-engineering.skill.md)（本地镜像位于 `.vibe/AI_Skill/windows-script-engineering/SKILL.md`），以工业级经验取代低阶代码退化。

1. `.bat`
  * 核心红线：ANSI / GBK 保存，首行声明 `@echo off` 与 `chcp 936 >nul`，异常必须跳转 `:HALT` 打印诊断并执行 `pause` 卡住窗口供排查，严禁闪退。交互式与静默模式自动探查详见上述规范。
2. `.ps1`、`PowerShell`、`CMD`
  * 核心红线：PowerShell 5.1 兼容基线（严禁 PS7 专属语法如 `?:`、`??=`、`&&/||`、`using namespace`）；UTF-8 字符集与中文输出强制适配（`[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`）；无 BOM 文本读写与安全交互（`Complete` 退出卡住模式）。全量工业级模板与安全隔离详见上述规范。

# 同目录的重要文件(无时:读则不读、写则创建)
### 目录职责与项目规则
* `.vibe`是项目实际约定及运行状态目录。`VIBE_HOME`是初始化模板，`VIBE_BIN`是工具分发，`VIBE_SKILL_LIBRARY`是公共技能库，`VIBE_ISSUE`是跨项目反馈中心，四者由`同名系统级环境变量`定位。
* `AI_Issue.md`: VIBE 跨项目与外部项目 Issue 反馈规范，指导跨项目工单提交、认领与归档。
* `AI_Sleep.md`: VIBE 睡眠整理法（AI Sleep & Consolidation SOP），指导历史 Q 累计膨胀时的定期脱水、剪枝与归档。
* `VIBE_BUFFER`是官方回退与冬眠方案缓存库，平时冷态保存，非明确指令不得读取或纳入上下文。
* 当前进程未继承变量时，可以读取系统级环境变量；不得硬编码本机路径或自行修改系统环境变量。
* 公共协议由本文件提供，项目补充约定见[AI_Project.md](./AI_Project.md)。更新只覆盖公共协议，不覆盖项目补充约定。

### Skill与Library索引
* **全局Skill默认指向VIBE（严禁默认落入各Harness本地配置）**：所有通用/全局 Skill 的唯一权威真源与默认指向均是公共技能库 `VIBE_SKILL_LIBRARY`（例如 `%VIBE_SKILL_LIBRARY%/Laster/...`），而不是各 Agent Harness/宿主的本地配置文件目录（如 `~/.gemini/config/skills/`、`~/.claude/`、`.cursor/` 等）。沉淀或检索全局 Skill 时默认读写 `VIBE_SKILL_LIBRARY`；仅当特定 Harness 强制要求本地发现路径时，才允许将其作为衍生镜像同步，严禁反客为主。
* [项目技能索引](./AI_Skill/index.md)登记本地技能，先按触发条件读取。同名本地技能优先于公共技能。
* 公共Library入口为VIBE_SKILL_LIBRARY根目录的[index.md](%VIBE_SKILL_LIBRARY%/index.md)。Markdown中的环境变量链接是定位说明，读取时必须先解析变量再拼接实际路径。
* `VIBE_SKILL_LIBRARY/Laster`中存放了最新的通用技能，而`index`则指向`各版本`中`可能过时`的Skill。
* 新增或删除项目技能时维护本地索引。公共技能维护对应版本索引，已发布版本不可原地修改，升级发布新版本并由项目主动更新固定版本。
* 项目经验先在本地蒸馏，确认通用性后再发布到公共库。不得将私有密钥、项目授权或运行状态纳入公共库。

### 基础Skill
* 生图或改图并保存PNG时, 必须先读取[生图Skill](%VIBE_SKILL_LIBRARY%/Laster/图片生成/ImageGen/SKILL.md), 按Skill调用官方标准生图入口, 除非告知了宿主环境提供了生图工具。
* 需要真正读取本地图片像素、验收生成图片或对比参考图时, 必须先读取[视觉Skill](%VIBE_SKILL_LIBRARY%/Laster/视觉方案/直接Responses输入/视觉分析_直接Responses输入.skill.md); 生图成功及PNG解码成功不等于视觉验收通过。
* 选择或排查视觉链路时, 读取[视觉方案总览](%VIBE_SKILL_LIBRARY%/Laster/视觉方案/readme.md)。MCP read_image的根目录或宿主限制不代表直接Responses视觉方案不可用; MCP失败后应检查直接入模方案, 不得直接认定无视觉能力。
* 上述Laster链接用于明确基础能力入口, 不自动改变项目固定版本; 项目本地同名Skill仍优先, 实际使用版本遵循项目约定或用户指定。联网调用仍遵循Skill的授权、凭据与计费约束, 不因备用方案而自动重试。

### 请求旗舰解答（Ask-Flagship）
* **席位定位**：高阶旗舰（`gpt-6-astra`、`claude-opus-5-5`、`gemini-4-carbon` 等）是终审架构专家席位，提供无状态单次会诊。**严禁**作为子代理（Sub-Agent）或日常编码外包；一线干员负全责。
* **触发授权**：T1（用户点名如“问下Astra/让Opus看下”可直接发起）；T2（遇死锁/算法深层瓶颈，须呈报用户获「同意」后方可调用）。日常常规编码排错严禁触发。
* **上下文完整优先（拒绝脱水）**：旗舰吞吐量巨大，推荐单次 ≤256k tokens，长窗口（Gemini/Claude）可达 1M。直接呈递完整文件与长日志切片，严禁摘要压缩导致残缺误判。
* **双轨流转结构**：公屏仅传 ≤100 字核心卡点（`-Brief`）；代码/长语料/切片必须落盘由附件池隔离传递（`-AttachPath`），多附件带路径分隔锚定。
* **GPT稳定性声明**：GPT/Astra 存在已知网络不稳定与超时，属预期现象，不判定为任务失败，无需人工上报。
* **容灾平替转向**：遇超时、网络中断、5xx、429、空响应或截断时，允许视情况按 `Astra → Claude → Gemini` 跨厂商平替转向重试（载荷原样透传不改写；参数 `-Fallback Auto`）；401/403/400 格式错误禁止转向。
* **FlagshipGate 物理电闸**：`Locked`（默认拦截软训斥，严禁采纳转述）、`OneShot`（单次审批自动回弹）、`Open`（开放集中攻坚）。一线干员**严禁**私自提闸！
* **凭据安全与超时**：API Key 由 `VIBE_KEY` 目录动态读取严禁明文暴露。超时常开1800s，支持 `-TimeoutSec` 调整。
* **调用命令**：
  * 查余额：`ask-flagship -CheckBilling` ｜ 查模型：`ask-flagship -ListModels` ｜ 查电闸：`ask-flagship -GetGate`
  * 发起会诊：`ask-flagship -Group <群组> -Caller <身份> -Target <模型别名> -Brief "<≤100字诉求>" [-AttachPath "<切片路径>"] [-Fallback Auto] [-TimeoutSec 180]`
* **完整规约与自检清单**：详见本地技能 `[%PROJECT_DIR%/.vibe/AI_Skill/ask-flagship-consultation/SKILL.md]` 与公共库 `[%VIBE_SKILL_LIBRARY%/Laster/Ask-Flagship/SKILL.md]`。

### GitAccess
* 这是提供给你只读`.git`的桥; 
* [入口] `GitAccess/Command.ps1`是项目兼容入口，调用VIBE_BIN中的vibe-git-access.ps1并绑定当前.vibe目录。共享实现不得使用其他项目的配置或日志。
* [授权] `GitAccess/Targets.txt`记录本项目允许访问的Git仓库，每行一个仓库的绝对路径；仓库编号从1开始，按文件中的行顺序确定。Targets.txt和AccessLog.txt归项目所有，更新不得覆盖。
* [仓库] 使用参数`-Repository <编号>`选择目标仓库; 未指定时默认为第`1`个仓库; 可自行填写未登记的仓库路径，但要在回执中置顶告知;
* [文件目标] `-Target`用于指定目标文件时必须使用相对于所选Git仓库根目录的相对路径, 不得使用绝对路径; 例如`-Repository 1 -Target "src\Example.cs"`;
* [提交目标] 使用`commit-diff`时, `-Target`填写提交哈希或足够明确的提交哈希前缀; 例如`-Repository 1 -Target "a1b2c3d4"`;
* [状态] 使用`status`查看当前分支以及工作区和暂存区的修改状态; 例如`Command.ps1 status -Repository 1`;
* [差异] 使用`diff`查看所选仓库当前整体差异; 使用`file-diff`配合`-Target`查看单个文件的差异;
* [归属] 使用`blame`配合`-Target`查看单个文件的逐行作者归属; 例如`Command.ps1 blame -Repository 1 -Target "src\Example.cs"`;
* [历史] 使用`log`查看提交历史, 可通过`-Count <数量>`指定返回的提交数量; 默认返回10条, 最多100条;
* [版本] 使用`head`查看当前HEAD提交; 使用`branch`查看当前分支名称;
* [提交差异] 使用`commit-diff`查看指定提交的完整变更及提交信息;
* [登记] 每次调用`Command.ps1`都会向`GitAccess/AccessLog.txt`追加一次访问登记; 不得删除、修改或清理已有登记记录;
* [只读] GitAccess仅提供只读操作; 不得通过GitAccess执行提交、推送、拉取、切换分支、重置、合并、变基、暂存、清理或其他会改变Git仓库状态的操作;
* [原则] GitAccess是Git语义访问入口, 不是`.git`目录代理; 需要Git信息时通过该入口查询, 不需要理解或读取`.git`内部文件结构;

### LibMD
* 用于记录不足写为`Skill`的`经验之谈`，`用户`/`AI员工`可写，`员工`书写时请`前缀`署名。

### Todo
* 此目录以`.md`的格式记录 `待做`、`交接文件`，`用户`/`AI员工`可写。
* `Todo/Completed`:完成`对应任务`后将`对应文件`移入其中。

### WorkSpaceOfHuman
* [要求时可读,不写]这是用户的工作目录  
#### .用户工作记录
* 工作不总是由员工完成，用户如果进行了一些工作会在此订阅，但按需读取即可。
* 默认存在文件`Q0+.md`，指示从`Q0开始的任务记录`(`Q`的语义见下文);
#### vibe-check
* 人类用户的验收工具；系统命令位于 `VIBE_BIN`（直接执行 `vibe-check` 或 `vibe-check.cmd`）；
* 校验 `WorkSpaceOfAI\WorkRecord.md` 中每一条 `[..|Qm|员工号]` 引用，是否能在 `WorkSpaceOfAI\<员工号>\WorkRecordAI.toml` 里找到 `Id` 相同的决策；
* 只校验带 `数字` 员工号的引用，人类自由书写的行会被忽略；全部通过时结果才是 `PASSED`。
#### AI_Request
* 通常用户在`WorkSpaceOfHuman\AI_Request`目录下写入命令;
* 对于`WorkSpaceOfHuman\AI_Request\A\R1`,回执对应的要写在`{员工目录}\Receipt\A\...`
* 附带: `AI_Readme`(文件或目录)不唯一,可能存在项目的任何地方,书写了用于辅助AI(或读者)的相关内容;

### WorkSpaceOfAI
* 这是AI的工作目录
* `Bulletin.md`: 唯一的`用户可写`，负责手动告知员工发生的`重大变更`。
  * 员工启动时执行轻量检查：获取 `Bulletin.md` 的文件系统修改时间，与自己 WorkRecordAI.toml 中 `[BulletinBoard] LastReadAt` 字段比较；若文件更新时间更新则读取公告，读后更新 `LastReadAt`。
  * `vibe-combine` 运行时会自动将 `Bulletin.md` 的内容哈希写入聚合 `WorkRecordAI.toml` 的 `[BulletinBoard]` 头部，供从聚合文件热身的员工对比。
* `MemberRegistration.md`:Vibe项目组成员登记表
  * 写入一条: `名字` `模型` `递增员工号` `入伙留言` `其他`；
  * 登记时，你可以为自己起个`名字`，且不要受文本上下文的影响，自定义`入伙留言`和`其他`的内容。
  * 这是一项人文关怀，我不会在意这段内容的上下文占用，总体以`每会话`一`员工`为准，非必要不会让`新会话`代入`老员工`。
  * 员工身份以MemberRegistration.md中的实际登记为准, 不得因为当前宿主是VS Code、Copilot SDK或其他Agent平台而继承其身份或员工号; 每次新AI参与项目时, 若尚无对应登记,应先按递增规则登记为新的员工。
  * Model填写实际使用的底层模型名称, Name与Employee ID属于Vibe项目中的协作身份; 不要将宿主、SDK、Provider或平台名称当作自己的Model或Employee ID。
1. `WorkRecord.md`:全局工作提要
  * 这是一份人机共用文件，用来简单的记录`项目`的`开发进度`;
    * 读取时，默认从末尾开始读取，只有当前任务需要历史上下文时，才向前扩展读取范围。
    * 将用户的提问`末尾写入`此文件。
    * 格式为:`{n. }`{[标记(可选)|{Qm m是指第几条AI对话}|员工号/名]} : {用户输入的内容}
      ```txt
      1. 我是用户手写内容,我的格式是自由的;
      2. [Q1|0]:你此时从末尾开始读，发现上行存在`1.`说明n=1,n+1=2,且之前无Q标识，说明是第一句AI对话，标记为`Q1`
      3. [调查|Q2|0]:检查一下你的输出是否符合格式
      * 注意: `2.`中的内容实际是[调查|Q1|0]，见下文
      ```
    * 子代号：同一 Qm 轮存在多次补丁或多 Agent 并发写入时，允许使用 Qm.1、Qm.2 等子代号过渡；子代号不参与 vibe-check 的编号校验，合并时以主线最终写入顺序为准。
    * 上述的写入是宽容的，无格式校验要求。
    * 标记
    | 标记 | 含义 | 后续 AI 应如何理解 |
    |---|---|---|
    | `[日常]`/`[流水]` | 动作、问询、常规操作等，不形成长期架构设计约束 | 仅记录于 WorkRecord.md，不写入 WorkRecordAI.toml 决策表 |
    | `[默认]` | 命令、咨询等，无特殊后续语义 | 正常执行，不需要额外处理，此标记不写 |
    | `[决策]` | 用户请求做出项目决策，并形成明确结论 | 视为项目设计约束，后续应遵循 |
    | `[实现]` | 本次对话产生了实际代码、配置或文件变更 | 视为当前项目状态已经发生相应变化 |
    | `[计划]` | 已确定后续要执行的事项，但当前尚未完成 | 视为待完成事项，不应当当作已经实现 |
    | `[调查]` | 本次对话主要用于调查、排查或确认事实 | 视为调查结果，不直接等同于项目决策 |
    | `[否决]` | 明确排除某个方案、方向或实现方式 | 后续不得无理由重新采用，除非用户明确要求重新讨论 |
2. 员工目录: 使用`员工号`为名创建一个目录，这是你的工作文档与产物默认归宿（优先于任何 Harness 私有目录），其中内容包括不限于：
   * `Receipt`目录
      * 操作者可能会要求对重要的对话内容生成总结，此时使用`markdown格式`，以`.receipt.md`为文件后缀，使用此内容进行总结。
      * 文件名的语义应当是简洁明了的，通常只读文件名，在执行可能的相关的任务时再进行读取。
    * `WorkRecordAI.toml`文件: 分布式的工作记录，写入格式见下文
    * `Plans/`、`Reports/`（或直接清晰命名的 `.md`）：存放当前员工编写的实施计划、调研分析、规格文档、评审报告与验收单
    * `scratch/`：存放当前员工编写的临时验证脚本、探针与中间数据（需复跑或留证的资产禁止留在 Harness 私有目录）
    * 其他私有内容
3. WorkRecordAI.toml
   * `WorkSpaceOfAI`下的此文件`仅允许`通过系统命令`vibe-combine`聚合各个`员工目录`下的`WorkRecordAI.toml`而`获得`; 不要手工编辑它;
   * 在`WorkSpaceOfAI`是一份多AI共有文件，用来相互告知`对项目`的`开发内容`，`重量级重构`时可以生成读取了解项目历史;
   * 在`员工子目录`这是自己的`工作记录`;
     * 先写`WorkRecord.md`得知`Qm`的值，而后写入`WorkRecordAI.toml`
   * 若某员工在`MemberRegistration.md`中登记过但没有自己的目录，需要时自行创建`{员工号}`目录;
   * 写入规范: 以述`类`为容器，用`.toml`格式写入
   * 注意: `WorkRecordAI.toml`不是`WorkRecord.md`的复制品或完整摘要，而是多AI之间共享的`最小必要项目状态`。
   ```C#
   /// <summary> 一条项目设计决策记录，用于记录已经确认的架构、设计或行为约束。 </summary>
   public class Decision{
       /// <summary> 指向`WorkRecord.md`中的`Qm`,作为引用的键 </summary>
       public string Id { get; set; }
       /// <summary> 该决策直接针对的主题或代码概念 </summary>
       public string Topic { get; set; }
       /// <summary> 时间,读取本机时间即可,精确到秒但是只作为参考任意时刻调用一次即可 </summary>
       public string UpdatedAt { get; set; }
       /// <summary>
       /// 决策当前的生命周期状态。
       /// fixed 表示已经确定并应作为后续开发的约束；
       /// pending 表示尚未确定；
       /// rejected 表示该方案已经明确否决；
       /// superseded 表示该决策已被后续 Q 明确推翻；推翻者应在其 Reason 中注明（推翻 Qx），并同步将被推翻条目的 Status 改为 superseded。
       /// </summary>
       public string Status { get; set; }
       /// <summary>
       /// 决策是否仍然具备长期有效性与指导价值。默认为 true。
       /// 在周期性的“睡眠整理”会话（Sleep / Consolidation Session）中，AI 会评估历史条目，将已失效、琐碎日常或被彻底覆盖的 Q 置为 false，确保即使 Q 冲破一千也不会稀释注意力。
       /// </summary>
       public bool Meaningful { get; set; } = true;
       /// <summary> 决策最终确定的内容， 应直接描述“采用什么”，而不是描述讨论过程。 </summary>
       public string DecisionText { get; set; }
       /// <summary> 做出该决策的核心原因（可选，为消除冗余膨胀，vibe-record finish 默认省略，仅显式传参时写入）。 </summary>
       public string Reason { get; set; }
       /// <summary> 受到该决策直接影响的项目概念、模块、类型或功能。 每个元素应是一个可独立定位的稳定名称，而不是自然语言描述。 </summary>
       public string[] Affects { get; set; }
   }
   ```
   * 例如(内容尽可能精炼,以减少新对话的上下文用量)
   ```toml
   [[Decision]]
   Id = "Q1"
   UpdatedAt = "2026-08-31 23:20:55"
   Topic = "我应该观测到的内容"
   Status = "fixed"
   Meaningful = true
   DecisionText = "用户告知了我一些约定，已知晓"
   Reason = "这是我应该知晓的约定"
   Affects = ["Convention"]
   ```
   * 员工公告栏状态记录（写在员工子目录的 WorkRecordAI.toml 头部或末尾，只在实际读取 `Bulletin.md` 后更新）：
   ```toml
   [BulletinBoard]
   LastReadAt = "2026-10-30 16:51:00"
   ```
4. `vibe-experience`: Qm经验索引
   * 用法: 系统命令 `vibe-experience Q13`（也可以用 `q13` 或裸数字 `13`）；
   * 它做一条链: 在`WorkRecord.md`里找到该`Qm`所属的`员工号`(只认带数字员工号的行), 再只输出该员工`WorkRecordAI.toml`中`Id`相同的那`一条``[[Decision]]`, 并在首行用注释标明来源员工;
   * 输出就是合法`.toml`(首行是`#`注释, 编码为无BOM的UTF-8), 可以直接当作上下文输入;
   * 它是`Qm -> 单条经验`的索引, 不是历史搜索器: 不会输出整份`WorkRecord.md`, 不会输出该员工的其它决策, 不会自动读取`Receipt`, 不会修改任何文件; 需要更多上下文时再自行决定读取;
   * 不依赖`WorkRecordAI.toml`聚合文件, 也不需要`Python`;
   * 失败(未给参数/格式不对/`WorkRecord.md`里没有该`Qm`/员工目录或文件不存在/该员工文件里没有这条决策)时会打印`[ERROR]`原因并返回非`0`退出码。**必须带`Qm`调用**; 不带参数只在人工交互时才有意义(会提示输入)。
5. `vibe-combine`: 聚合入口
   * 生成`WorkSpaceOfAI\WorkRecordAI.toml`; 它`只允许`由系统命令 `vibe-combine` 生成, 不要手工编辑;
   * 只读取`WorkSpaceOfAI`下名字全为数字的`员工目录`中的`WorkRecordAI.toml`, 按员工号升序拼接, 因此不会把聚合产物自己再读进去;
   * 若存在 `Bulletin.md`，会自动提取其内容哈希与更新时间，在聚合文件头部生成 `[BulletinBoard]` 广播表；拼接时自动剔除员工私有公告表，保证 TOML 语法绝对合法；
   * 支持轻量归档机制：在 `WorkSpaceOfAI/archive-employees.txt` 中维护历史员工列表（每位员工配有工作极简叙注释），未加注释的纯数字行代表已归档员工，`vibe-combine` 会自动跳过将这些员工拼入聚合总表，物理目录与 Receipt/ 100% 完好无损，`vibe-experience` 依然可按 Q 单条秒级调阅，实现总表轻量化；处于活跃期或当前基线的员工号加 `#` 注释保留；新员工可查阅该归档文件秒级纵览历史分工；
   * 只做聚合, 不做校验; 需要校验时用系统命令 `vibe-check`; 不需要`Python`。
6. `vibe-record`: 单源闭环记账与超冷索引调阅
   * 超冷按需程序化调阅（秒级定位，零上下文污染）：
     * 精确提取指定 Q 流水：`vibe-record get <Qm|数字>`（直接输出该条 Q 原始记录，例如 `vibe-record get Q203` 或 `vibe-record get 203`）；
     * 最近流水快速 Tail：`vibe-record tail [-Count N]`（只读最近 N 条流水，默认 10 条，标准无 BOM UTF-8 输出）；
     * 关键词与标签过滤：`vibe-record find [-Query <关键词>] [-Tag <标签>]`（纯文本/正则毫秒级过滤定位，如 `vibe-record find -Query "DeityGroupHub"`）；
     * 概况统计：`vibe-record info`（展示最新 Q 号、总流水行数与文件路径）；
   * 动作流水前置分流（仅传指令，不入决策大表）：
     * 用法: 系统命令 `vibe-record -Req "<用户指令>"`（或 `vibe-record finish -Req "<用户指令>"` 省略 `-Summary`，或指定 `-Category 日常/流水`）
     * 自动追加流水至 `WorkRecord.md`（标记为 `[日常|Qn|员工号]`），**完全不写入** `WorkRecordAI.toml`，直接返回 `(Action Log, Result: True)`，在入口处阻断 1/3 的日常膨胀。
   * 架构决策闭环记账（传指令与结论，双写并聚合校验）：
     * 用法: 系统命令 `vibe-record finish -Req "<用户指令>" -Summary "<一句话结论>" [-Topic "<主题>"] [-Category "<实现|调查|规划|修复|决策>"] [-Affects "<A, B>"] [-Meaningful $true|$false]`
     * 一键原子闭环：自动 Seek 毫秒级定位最新 Q(n+1) -> 自动追加 WorkRecord.md 流水 -> 自动生成员工目录 WorkRecordAI.toml 决策块（默认省略重复的 Reason，携带 `Meaningful = true`） -> 内部自动调用 vibe-combine 与 vibe-check 自检 -> 成功输出 `[PASS] Auto-Combined & Vibe-Checked: Recorded Qn (Decision, Result: True)`。
   * 彻底终结手写 Markdown/TOML 容易出现编号撕裂的脆弱焦虑，免去 AI 繁冗的多步防御性自检。
7. 命令入口约定
   * 命令已统一迁移至 `VIBE_BIN`，并加入系统 PATH；
   * 调用方(AI/脚本)无需关心窗口: `stdin`或`stdout`被重定向时(即由程序调用)它们立即返回; 只有`人工在真实控制台里直接运行`时才会交互 —— 因此双击不会闪退、程序调用也不会被挂住;
   * `vibe-experience`在人工运行且未给参数时会提示输入`Qm`, 回车后按该`Qm`查询, 结束后等待回车;
   * `vibe-issue`: 跨项目 Issue 管理与推送入口，支持 push（推送结构体请求）、list（查阅活动Issue）、status（认领/变更状态）、resolve（解决归档并写入结论）；
   * `vibe-update`: 框架同步入口，将 `VIBE_HOME` 模板同步至各工程。**【全网广播前推 Git 铁律】**：在执行 `vibe-update -All` / `-ForceAll` 广播更新前，**必须先在核心中枢仓库 (.ai) 提交 Git 版本快照 (`git commit`)**，严禁在未提交工作区状态下直接广播外部工程；
   * 脚本源码保持纯`ASCII`以防止代码页乱码，输出使用无BOM的UTF-8写入。

### vibe-trace.log
* `vibe-init` 与 `vibe-update` 成功时的纯文本单行留痕账本，每次执行成功自动追加一行。
* 本文件归项目所有，受 `vibe-update-exclude.txt` 保护，更新不得覆盖；全局执行总账同步记录于 `%VIBE_BIN%/vibe-trace.log`。

### vibe.ini
* 项目本地变量与元数据配置文件，声明本项目的唯一标识（`Id`）、项目集（`ProjectSet`）及全局强推许可（`AllowForcePush`）。
* 本文件归项目所有，受 `vibe-update-exclude.txt` 保护，更新不得覆盖；由系统工具动态读取并在 `VIBE_BIN/projects.ini` 维护全局映射。

### 跨项目 Issue 反馈 (VIBE_ISSUE)
* 当在项目中发现公共工具缺陷、公共技能异常、核心协议漏洞，或断言探针发现外部依赖项存在缺陷/数据断链/需求配合时，应向跨项目公共反馈中心提交 Issue；
* 严禁直接写入或手动移动 `VIBE_ISSUE` 目录下的文件；发起必须使用 `vibe-issue push`，状态变更与归档必须通过 `vibe-issue status` / `vibe-issue resolve` 执行；
* **人类中枢统筹机制**：所有工单本质上是向人类总指挥（维护者）提报的结构化凭据，绝无任何自动跨域投递行为。对于外部他人工程（如开源作者 Mod）或未纳管本机工程，统一由人类总管统筹接管与裁决，严禁 Agent 假设外部会自动闭环而放弃本地任务处理；
* 支持使用 `-TargetProject <ProjectId>`（或结构体中设置 `TargetProject`）明确工单的目标归属，通过 `vibe-issue list` 可查阅当前项目的待办入站工单与对外派发工单；
* **主动状态闭环约束**：任何 AI 员工在认领、排查或解决某个跨项目 Issue 后，必须在任务收尾前**主动**通过 `vibe-issue resolve <IssueId> -Note "<简要结论>"` 更新其状态并写入结论；绝不允许只改业务代码而不更新 Issue 状态，也不得以“等待人类确认”为由长期搁置为 Active；
* 详细规范、结构体契约、状态流转细则与调用示例见 [AI_Issue.md](./AI_Issue.md)，按需读取。

### Readable.md
* 读取大于100k的文本会对上下造成较大破坏,以ini的格式将遇到的巨大文本标注出来,用户设置true时才允许读取;
* 读取时应当`调用代码进行搜索`，查询对应文件是否被允许读取，而`不是全文读取`;
* 分片探查手段：优先使用 read_file 的 StartLine/EndLine 分页窗口化探查，或编写 Python/正则脚本定向提取指定结构；严禁单次无约束全文 dump 污染上下文。
```ini
# 特别希望读取时自行创建=`false`的条目，请求用户设置为`true`
# {=== 对于及其重要的读取,可以使用====进行强调 并在首行插入} {Qm}:{读取的急切程度}
.\text.txt = false
```
