# 项目 Skill 索引

本文件归项目所有，更新不得覆盖。项目专属技能在下表登记；同名项目技能优先。

| Skill | 路径 | 触发条件 | 适用范围 |
| --- | --- | --- | --- |
| TipTap Markdown 双向往返失真与旁路批注漂移治理 | [tiptap-markdown-roundtrip-and-sidecar-annotation-drift-remedy/SKILL.md](./tiptap-markdown-roundtrip-and-sidecar-annotation-drift-remedy/SKILL.md) | WYSIWYG 与源码切换破坏 Markdown 格式、图片自定义协议泄漏正文、旁路批注高亮错位或编辑漂移 | TipTap / ProseMirror、markdown-it 序列化、DecorationSet 上下文三元组锚定 |
| MDSet Studio Agent 命令行协作桥操作手册 | [mdset-agent-cli-bridge/SKILL.md](./mdset-agent-cli-bridge/SKILL.md) | AI Agent 需要对 MDSet Studio (`*.mdset`) 工作区执行增删改查、获取绝对路径直写纯净 `.md`、同步第一页目录或管理资产/旁路批注 | `mdset` CLI、`*.mdset` 清单、第一页 TOC 锚块、旁路批注与工作区健康检查 |

公共Library索引位于系统级环境变量VIBE_SKILL_LIBRARY指向目录的index.md。读取项目[固定版本](../skill-library.version)，再通过Library索引加载versions/该版本/index.md中的公共Skill索引。

索引缺失或固定版本不可用时报告问题，不遍历库，也不自动切换版本。
