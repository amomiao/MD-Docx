# TipTap Markdown 双向往返失真与旁路批注漂移治理 (TipTapMarkdownRoundtripAndSidecarAnnotationDriftRemedy)

> **来源蒸馏**：`aguingand/tiptap-markdown`（Parser/Serializer 管线与节点扩展规范）+ `hypothesis/client`（`match-quote.ts` W3C TextQuote 加权上下文锚定算法）
> **适用范围**：基于 TipTap / ProseMirror 构建所见即所得 Markdown 编辑器，要求磁盘 `.md` 100% 纯净无私有语法污染、且支持旁路 JSON 批注高亮。

---

## 1. 触发病因 (Trigger Syndrome)

1. **Markdown 往返破坏与 Git 噪点**：WYSIWYG 与源码切换时，代码块末尾多出空行、行内强调（`** bold **`）因空格贴边失效、GFM 表格或 Callout（`> [!INFO]`）/ `==高亮==` 被吃掉、未编辑的页面仅切换视图也被重写格式。
2. **自定义资产协议泄漏至正文**：图片为了在 WebView2 中渲染改成了 `mdset://assets/...` 或 `data:` URI，保存时误写入 `.md` 破坏纯文本与跨机可移植性。
3. **旁路批注破坏 DOM 或编辑漂移**：用 `html.replace(...)` 渲染批注导致跨标签/重复词错位；直接存 ProseMirror 内部 `pos` 导致与纯文本偏移不等价、外部修改 `.md` 后批注大面积失效。

---

## 2. 核心架构处方

### 2.1 Markdown 解析管线（`markdown-it` → DOM 归一化 → ProseMirror）
1. **剥离渲染尾换行（`withoutNewLine`）**：对 `markdown-it` 的 `hardbreak`、`softbreak`、`fence`、`code_block` 与 `renderToken` 包装去尾 `\n`（保留单独 `\n` 软换行），防止 ProseMirror 在代码块与段落间插入幽灵空行。
2. **块级节点脱壳（`normalizeBlocks`）**：`markdown-it` 常将图片、自定义块包裹在 `<p>` 内；在喂给 ProseMirror 前，将命中块级 tag 的子元素从 `<p>` 中拆出。
3. **代码块尾换行清洗**：解析 DOM 后移除 `</code></pre>` 前多余的单个 `\n`。
4. **语义扩展白名单**：
   * `==高亮==`：通过 `markdown-it` 内联规则解析为 `<mark>`，序列化回 `==text==`。
   * GitHub Callout（`> [!INFO|TIP|WARNING|DANGER]`）：在 `blockquote` 基础上识别首行 `[!TYPE]` 标记，渲染为结构化 Callout 样式节点，序列化严格还原为标准 `> [!TYPE]` 引用块，绝不写入 HTML `<div>`。
   * Mermaid / LaTeX：围栏代码块 ` ```mermaid ` 与 ` ```math ` / `$$...$$`、` $...$ ` 保留原始源码，展示层通过 React NodeView 渲染，底层 `.md` 保持 100% 标准语法。
5. **图片双源属性隔离**：ProseMirror `image` 节点维护 `mdSrc`（原始相对路径如 `../assets/8f3a1c_pic.png`）与渲染态 `src`（如 `mdset://assets/8f3a1c_pic.png`）；序列化时**永远且仅输出 `mdSrc`**。

### 2.2 Markdown 序列化与防噪点守则
1. **CommonMark 定界符空格外推（`expelEnclosingWhitespace`）**：对 `bold`、`italic`、`strike`、`highlight` 启用空格外推，避免生成 `** text **` 这类无效强调语法。
2. **表格可序列化守卫（`isMarkdownSerializable`）**：检查首行全为 `tableHeader`、无跨行/跨列合并、单元格内无多块节点，并置 `state.inTable = true` 转义单元格内 `|` 与换行；否则降级安全输出。
3. **脏标记按需回写（Dirty-Flag Lazy Serialization）**：
   * 打开页面或外部加载后，保留 `originalRawMarkdown` 基准串且置 `isWysiwygDirty = false`。
   * 仅当用户在 WYSIWYG 产生实质文档事务（`transaction.docChanged`）时置脏并在切源码/保存时执行序列化；否则切源码直接展示原串，实现零无意义 Git Diff。

### 2.3 旁路批注锚定与 `DecorationSet` 引擎（源自 `hypothesis/client`）
1. **持久化权威锚点**：`meta/comments.json` 严禁依赖 ProseMirror 内部 `pos`，必须保存：
   * `quote`（选中纯文本）
   * `prefix`（前 32 字符上下文）
   * `suffix`（后 32 字符上下文）
   * `fromOffset` / `toOffset`（纯文本扁平坐标，仅作 tie-breaker `hint`）
2. **扁平文本索引 ↔ ProseMirror Pos 双向映射**：
   * 遍历 `doc.descendants` 收集文本节点片段 `{ textStart, textEnd, pmFrom, pmTo }`，块级边界插入 `\n` 分隔符，支持跨段落检索与精准还原 `[pmFrom, pmTo]`。
3. **两阶段加权匹配算法（Exact-First + Fuzzy Fallback）**：
   * 阶段一：优先 `indexOf` 枚举全量精确命中（复杂度极低，覆盖 95% 场景）。
   * 阶段二：若精确命中为 0（如外部编辑器微调了措辞），以滑窗编辑距离（上限 `min(64, floor(quote.length * 0.35))`）检索候选区间。
   * 加权综合打分（源自 `hypothesis/client`）：
     * `quoteWeight = 50`、`prefixWeight = 20`、`suffixWeight = 20`、`posWeight = 2`（消除文档重复词歧义）。
     * 归一化得分 `< 0.72` 时不强行错位高亮，安全降级为 `orphaned: true`（右侧卡片保留完整讨论并标“孤立批注”）。
4. **编辑态零抖动追踪**：
   * 批注高亮通过独立 ProseMirror Plugin 持有 `DecorationSet`（`Decoration.inline(pmFrom, pmTo, { class: 'comment-hl', 'data-thread-id': id })`）。
   * 键入时在 `state.apply(tr, set)` 中直接调用 `set.map(tr.mapping, tr.doc)` 实时映射区间；保存批注时从最新映射位置反算最新 `prefix / quote / suffix` 写回 `comments.json`。

---

## 3. 验收自检清单 (Vitest Round-Trip Gate)
- [ ] GFM 标题、加粗/斜体/删除线/行内代码/`==高亮==`、有序/无序/任务列表、表格、分割线、代码块往返 100% 保真。
- [ ] Callout (`> [!INFO]`)、Mermaid (` ```mermaid `)、LaTeX (`$$...$$`) 往返不丢标记且不残留 HTML。
- [ ] 图片渲染走 `mdset://` 但序列化回 `.md` 保持 `../assets/xxx.png`。
- [ ] 文档含重复短语时，凭 `prefix/suffix` 100% 命中正确那处；原文删除后自动降级为 `orphaned: true`。
- [ ] WYSIWYG 未编辑直接切源码，返回字符与原串完全相等（零 Diff）。
