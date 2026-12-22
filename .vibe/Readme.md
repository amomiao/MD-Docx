# VIBE 项目模板

版本：V1.7.1

VIBE_HOME仅提供项目初始化骨架与公共协议。项目实际入口是初始化后的.vibe中的[AI_Readme.md](./AI_Readme.md)，项目补充规则见[AI_Project.md](./AI_Project.md)。

## 核心目录体系

| 系统级环境变量 | 职责 | 索引 |
| --- | --- | --- |
| VIBE_HOME | 初始化模板 | 本文和AI_Readme.md |
| VIBE_BIN | 可执行工具及配套文件 | 工具目录根部index.md |
| VIBE_SKILL_LIBRARY | 版本化公共技能 | Library目录根部index.md，再定位版本Skill索引 |
| VIBE_ISSUE | 跨项目公共Issue反馈中心 | Issue目录根部Readme.md和index.md |
| VIBE_BUFFER | 官方回退方案缓存库 | 内部index.md，冷态保存非指令不读取 |

环境变量是定位依据，不硬编码本机绝对路径。Markdown中的变量链接需要调用方解析变量后访问。

- [本地Skill索引](./AI_Skill/index.md)：登记项目技能，同名本地技能优先。
- [公共Library索引](%VIBE_SKILL_LIBRARY%/index.md)：按[项目固定版本](./skill-library.version)定位公共Skill索引。
- [工具索引](%VIBE_BIN%/index.md)：按需读取命令说明。
- [跨项目Issue规范](./AI_Issue.md)：按需读取跨项目Issue反馈与推送协议。

## 初始化与更新

在项目根目录执行vibe-init，从VIBE_HOME创建.vibe，已有.vibe时拒绝覆盖。模板员工登记与工作记录为空，不携带真实项目身份或授权。

在已有项目根目录执行vibe-update（或使用vibe-update -All执行全局强推）。保护清单位于VIBE_BIN的cp-vibe-update/vibe-update-exclude.txt。更新保留本地Skill、AI_Project.md、skill-library.version、人机工作区、Git授权与日志、Readable.md、vibe-trace.log以及vibe.ini。缺失的项目文件按需创建，不重置已有内容。

vibe-init与vibe-update执行成功时，均会在项目.vibe/vibe-trace.log与全局%VIBE_BIN%/vibe-trace.log中按行追加留痕，并动态注册/刷新VIBE_BIN/projects.ini。

更新不会自动删除目标独有文件。首次迁移仅在确认旧文件与公共库副本一致后清理旧公共Skill；项目特有或修改过的文件保留。初次拆解增加的AI_Project.md、固定版本及本地索引应在迁移时补齐。

## 模板骨架

- AI_Readme.md：受管理的公共协议入口。
- AI_Issue.md：跨项目Issue反馈规范与结构体契约（按需读取）。
- vibe.ini：项目本地变量与元数据初始文件（声明项目唯一Id与项目集）。
- AI_Project.md：项目补充约定初始文件。
- AI_Skill/index.md：本地技能索引初始文件。
- skill-library.version：新项目默认固定的公共技能版本。
- GitAccess/Command.ps1：转发到VIBE_BIN的Git只读兼容入口。
- GitAccess/Targets.txt和AccessLog.txt：空白项目授权与日志。
- WorkSpaceOfAI：空白员工登记、工作记录与员工目录骨架。
- WorkSpaceOfHuman/AI_Request：用户请求目录骨架。

## Git与工作记录

Git共享实现位于VIBE_BIN/vibe-git-access.ps1，兼容入口明确绑定本项目.vibe。仓库登记与访问日志仍在项目GitAccess目录，更新不覆盖。禁止直接访问.git，Git操作仅通过只读桥进行。

AI会话先登记员工，再维护全局WorkRecord.md和员工WorkRecordAI.toml。vibe-check校验引用链，vibe-combine生成聚合记录，vibe-experience按Qm查询单条决策，vibe-issue推送跨项目结构体Issue请求；解决Issue后须主动调用vibe-issue resolve完成状态闭环。

VIBE_BIN中的KEY目录禁止AI或自动化工具访问。超过100KB文本继续遵循Readable.md许可规则。
