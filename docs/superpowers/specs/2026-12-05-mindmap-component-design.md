# 通用思维导图组件（`dontskb-mindmap`）设计规格

- **状态**：已定稿（完成实现可行性审查、Stitch 视觉稿确认与用户授权，进入实施阶段）
- **适用范围**：`@dontskb/editor`、Web 工作区（`apps/web`）、Flutter 内嵌编辑器（`apps/editor-host`）、独立公开博客与桌面预览（`backend/blog/frontend`）、内置写作助手提示词（`backend/agent`）、Flutter 原生 Agent 对话（`apps/flutter_client`）
- **视觉母本**：[DESIGN.md](../../../DESIGN.md) · [Native 设计系统](../../design/design-system.md)（工作区）；独立蓝灰阅读体系（公开博客，见 [mermaid.ts](../../../backend/blog/frontend/src/lib/mermaid.ts)）
- **Stitch 视觉稿**：
  - 桌面编辑器 & Agent 卡片：[MindMap Block · Desktop Editor & Agent](https://stitch.google.com/projects/3035165904684152636?node-id=1b73c037fcc846f6a986de0d8390cd9d)
  - 移动端触控编辑态：[MindMap Block · Mobile Touch Editing](https://stitch.google.com/projects/3035165904684152636?node-id=d6d24674b47d4e89bfa162ed025d4bd6)
- **关联契约**：[内容定义与分层校验](../../content-contracts.md) · [产品与工程共识](../../product.md)

---

## 1. 背景与核心意图（Intent & Why）

在 DontsKb 中从零开始写一篇长文时，直接面对空白编辑器逐段敲标题和正文往往不容易起头。思维导图更适合作为写作前的**构思与大纲工具**：先自由发散节点、拖动调整分支层级与先后顺序、记下每个章节的简短要点，理顺行文脉络后再落成正式文章。

同时，思维导图不应该被做成一次性挂在「发布博客」流程里的特例功能，而应该作为 DontsKb 现有的**通用正文内容块能力**打通全链路：

1. **写作构思与正文衔接**：作者在文章任意位置插入思维导图块，直接在画布中用键盘流和拖拽理清思路，必要时一键将导图展开为下方的正文标题骨架，直接开始扩写。
2. **文章配图与公开博客**：写完文章后，导图可保留在文首作为总览或插在文内拆解概念；发布到公开博客时随正文快照自然带出并可交互浏览，无需在发布弹窗另造一套生成流程。
3. **内置 Agent 原生协同**：Agent 既可以在对话里直接画出思维导图（如头脑风暴大纲、归纳既有文章脉络），也可以通过现有受校验的内容变更提案直接将思维导图插入文章。Web 与 Flutter 两端 Agent 对话均原生渲染该组件，并支持流式逐行生长。

---

## 2. 目标、非目标与反目标（Goals, Non-Goals & Anti-Goals）

### 2.1 目标

1. **零数据库迁移、零正文 Schema 升级**：复用版本 10 `codeBlock` 承载受控富块的既有机制，新增 `dontskb-mindmap` 块，天然继承 `blockId`、`widthPercent`、`alignment`、`blockHeight`、本地 Dexie 草稿、修订号乐观锁、不可变历史、全文搜索索引与 Markdown 导出往返。
2. **Markdown 大纲作为唯一源码格式**：底层持久化采用人眼可读、AI 易生成、流式友好的 Markdown 大纲语法（`#` 标题 + `-` 缩进列表 + `>` 节点备注），与交互式画布双向同步。
3. **顺手的画布交互与「一键展开大纲」**：
   - Web 编辑器与 Flutter `editor-host` 按需懒加载 `mind-elixir` 提供直接画布编辑（键盘流增删改、拖拽调整父子与顺序、分支折叠、缩放平移、布局切换、节点备注编辑、全屏放大编辑）。
   - 提供「展开为正文大纲」动作，以单次可撤销事务在导图下方生成对应章节骨架与要点段落。
4. **全端一致只读交互与 Agent 流式支持**：
   - 公开博客（含桌面预览）、Web 只读正文与 Web Agent 对话使用同一套只读交互画布（缩放、平移、折叠、查看节点备注、全屏放大）。
   - Flutter 原生 Agent 对话解析同一份 Markdown 大纲，以纯 Dart 原生树画布渲染（支持缩放平移、折叠、查看节点备注、流式逐行生长），与共享 fixture 校验一致。
   - 更新 `backend/agent` 提示词，使 Agent 知道何时以及如何输出 `dontskb-mindmap`。

### 2.2 非目标

- **不在博客发布弹窗中新增「AI 生成思维导图」表单字段或独立快照字段**：需要为已有文章补导图时，直接让 Agent 写入文章正文或作者自行插入。
- **不做导图与下方已展开正文的双向实时绑定**：展开为正文骨架是一次性起草辅助动作，展开后正文与导图各自独立编辑，避免后续改写正文时出现复杂同步冲突或意外覆盖用户文字。
- **不引入重型桌面脑图特性**：不做鱼骨图、组织架构图、节点图片/公式、跨节点自由关联线、概要括号、XMind/FreeMind 二进制导入导出。
- **不修改 Java 业务 API、OpenAPI 契约或数据库迁移**：服务端把 `dontskb-mindmap` 视为标准 `codeBlock`，全文搜索自动索引其中的 Markdown 标题与备注文本。

### 2.3 反目标（必须严守的工程红线）

- **绝不把正文数据锁死在第三方库私有格式**：正文里只存我们自己定义的受控 Markdown 大纲，禁止将 `mind-elixir` 内部 JSON（含随机 ID、坐标、内部主题对象）直接写入文档。
- **绝不破坏 `apps/web/tests/unit/style-boundaries.test.ts` 与公开博客视觉隔离红线**：
  - 严禁在 `apps/web/src` 下新增任何 `.css` 文件；`apps/web/src` 现有共享 CSS 总行数须继续低于 1500 行；
  - 严禁把工作区 Native 样式写入会被公开博客共享导入的 `packages/editor/src/browser/rich-blocks.css`；
  - 思维导图基础与覆盖样式放在独立按需样式文件 `packages/editor/src/browser/mindmap.css`（仅通过组件专属中性变量 `--kb-mm-*` 驱动，由工作区与公开博客各自注入主题令牌映射），确保无导图页面与公开博客首屏零额外 CSS 负载。
- **绝不违背 Native 设计系统（`DESIGN.md`）与博客独立蓝灰体系**：严禁保留 `mind-elixir` 默认的彩色彩虹分支样式；工作区严禁在暖琥珀/Glow 上使用白色文字；公开博客严格沿用博客独立蓝灰阅读色板；严禁把普通滚轮或移动端正文单指垂直滚动劫持成画布缩放/平移导致长文阅读卡死。
- **绝不破坏编辑器焦点、撤销与中文输入法（IME）安全**：画布内的键盘按键、拖拽和 IME 组合输入禁止冒泡给 Tiptap/ProseMirror 引发误删块、光标乱跳或损坏草稿。
- **绝不增加无导图页面的首屏包体积**：`mind-elixir` 在 Web、`editor-host` 与公开博客必须严格按需懒加载。
- **绝不破坏 Flutter 平台视图护栏**：Flutter 原生 Agent 渲染使用纯 Dart Widget，不引入 WebView，也不在平台视图上叠加 `BackdropFilter`。
- **绝不触碰工作区中无关未提交改动**（当前工作区存在其他任务的 Agent 概览本地修改，实施时须严格隔离）。

---

## 3. 方案比选与已拍板决策（Approaches Considered & Approved Decision）

| 维度 | 方案 A（已选）：`dontskb-mindmap` Markdown 大纲 + `mind-elixir` 画布 + Flutter 原生 Agent | 方案 B（放弃）：自研轻量 SVG/DOM 交互思维导图 | 方案 C（放弃）：`markmap` 文本大纲驱动预览 |
| --- | --- | --- | --- |
| 写大纲手感 | 画布直接键盘流（`Tab`/`Enter`/双击/拖拽调序与换父）+ 源码双向同步，贴合发散构思 | 理论上可实现，但拖拽换父、动态避让、平滑缩放等细节全需自研打磨 | 只能在源码区敲缩进文本，画布仅只读浏览，缺少思维导图编辑体感 |
| 三端 Web 复用 | `mind-elixir` 零依赖、MIT、~33 kB gzipped、框架无关，Web / `editor-host` / 博客直接共用并按需懒加载 | 原生 DOM/SVG 三端共用、零外部依赖 | 框架无关 SVG，三端共用且极轻 |
| AI 与迁移友好度 | 底层存受控 Markdown 大纲，AI 输出极稳、支持流式逐行长出分支，纯文本导出人眼可读 | 同左 | 天然 Markdown，但画布不可编辑 |
| 工程风险与成本 | 需重点做好 Tiptap 节点视图事件/IME/滚轮隔离与 Native 主题覆写，整体周期可控 | 交互与布局边缘 case 维护成本高 | 实现最轻，但无法满足「用导图组件编写大纲」的核心体验 |

**同期排除的开源备选**：
- **KityMinder（`kityminder-core`）**：虽支持 Markdown 协议，但已停止维护多年且依赖 Sea.js/Grunt/AngularJS 遗留栈，与当前 Vite 8 + TypeScript 5 + ESM 体系不兼容。
- **SimpleMindMap（`simple-mind-map`）**：偏重型独立脑图应用，体量与视觉覆写成本偏高，与 DontsKb 安静写作定位不匹配。
- **Mermaid `mindmap`**：仓库虽已内置 Mermaid，但仅静态出图，无法交互编辑、拖拽或折叠。
- **React Flow（`@xyflow/react`）**：强绑定 React，无法在无框架的 `apps/editor-host` 与 `backend/blog/frontend` 中复用，且非专用树形脑图键盘流引擎。

**已确认结论**：采用**方案 A**，并将「节点简短备注」与「一键展开为下方正文标题骨架」纳入本期实现范围。

---

## 4. 统一数据契约：`dontskb-mindmap` Markdown 大纲格式

### 4.1 语言标识与所属边界

- `codeBlock` 的 `language` 固定为 `dontskb-mindmap`，纳入 `DONTSKB_RICH_BLOCK_LANGUAGES`。
- `packages/editor/src/browser/syntax-languages.ts` 注册 `'dontskb-mindmap': ['思维导图', common.markdown!]`。
- 中文类别标签（`richBlockKindLabel`）：`思维导图`。
- **关键区分**：与现有四个 `dontskb-*` 富块（JSON 负载）不同，`dontskb-mindmap` 的源码负载为**受控 Markdown 大纲**；`parseRichBlock(language, source)` 对内按语言分派，对外统一返回 `ParsedRichBlock` 判别联合类型。

### 4.2 语法规范（解析宽容、序列化唯一）

#### 可选布局头（Frontmatter）

仅当非空源码以单独一行 `---` 开头且存在闭合行 `---` 时解析，仅识别白名单键 `layout`（未知键忽略）：
- `layout: right`（默认，自左向右逻辑大纲，一级分支自上而下对应行文顺序）
- `layout: left`（自右向左）
- `layout: both`（左右双向发散）

序列化规则：当 `layout === 'right'` 时**省略 frontmatter**，保持源码极致干净；仅当 `layout` 为 `left` 或 `both` 时输出：

```markdown
---
layout: both
---
```

#### 节点层级语法

支持标题行与列表行混用，也支持纯标题或纯缩进列表，确保人工粘贴、AI 生成和画布编辑均无缝工作：

1. **标题行**：`^(#{1,6})\s+(.+)$`
   - `#` 对应层级 `0`（根），`##` 对应层级 `1`，以此类推至 `######`（层级 `5`）。
   - 解析器维护当前活跃标题深度 `activeHeadingDepth`（初始 `-1`）。
   - **单根归一化**：整份大纲永远产出一棵单根树：
     - 首个 `#` 作为唯一根节点；若后续再出现 `#`，自动作为根节点的一级子节点（层级 `1`），避免多根报错。
     - 若文档从 `##` 开始而没有 `#`，以首个最高级标题作为根，或当存在多个同级顶层项时合成默认根节点（标题为 `思维导图`）。
     - 若文档不含任何标题、仅有列表：仅有 1 个顶层列表项时它就是根节点；有多个顶层列表项时合成根节点（标题为 `思维导图`），各顶层列表项挂在其下。
2. **列表行**：`^([ \t]*)(?:[-*+]|\d+\.)\s+(.+)$`
   - 每个 `\t` 按 2 空格折算缩进列宽 `indent`。
   - 解析器维护列表缩进栈（记录每层列表项的 `indent` 与目标父节点）：
     - 若 `activeHeadingDepth >= 0`，首个无缩进（或回到基准缩进）的列表项挂在当前活跃标题节点下；
     - 缩进更深（`indent > 栈顶 indent`）的列表项挂在上一个列表项下；
     - 缩进回退时按栈回溯到最近的严格更小缩进父节点，若无可回退则挂在当前活跃标题下（或根节点下）。
3. **节点备注行**：`^([ \t]*)>\s?(.*)$`
   - 紧跟在任意节点行之后的一个或多个 `>` 行归属于该最近解析出的节点（跳过中间空行时不自动续接，空行结束当前备注块）。
   - 多行 `>` 文本以 `\n` 拼接存入该节点的 `note` 字段，首尾多余空白裁剪；纯空 `>` 行保留段落空行或忽略首尾空行。
   - 节点无归属（出现在第一个节点之前）的裸 `>` 行被忽略。
4. **其他普通行与防静默丢字规则（已拍板：严格报错）**：
   - 空行与独立 HTML 注释行（`<!-- ... -->`）忽略；
   - **非流式模式下，遇到任何既非 frontmatter、也非标题（`#`）、列表（`-`/`*`/`+`/`1.`）、备注（`>`）、空行或注释行的普通非空行，TS 与 Dart 解析器统一判为解析失败，返回含具体 1-based 行号的错误信息**（如 `第 4 行无法识别为节点或备注，请以 #、- 或 > 开头`），前端展示格式提示并保留完整源码可见，**绝不静默忽略以防画布编辑回写永久丢字**。
   - 若整份源码不含任何有效节点，同样返回解析失败与原始源码兜底。
5. **`layout: both`（双向发散）的确定性左右分配规则**：
   - Markdown 源码不引入单分支左右标记，保持大纲语法纯净；
   - 当 `layout === 'both'` 且根节点下有 `n` 个一级分支时，TS 与 Dart 采用完全一致的确定性平衡规则：**索引 `0 <= i < Math.ceil(n / 2)` 置于右侧，其余置于左侧**（`n === 1` 时置于右侧）。画布拖拽调整的是节点顺序与父子层级，不承诺持久化手工左右侧归属。

#### 规范序列化规则（画布改动回写时使用）

为了保证画布编辑后写回的源码干净、稳定且与 diff 友好：
- `depth === 0`（根节点）：`# <text>`
- `depth === 1`（一级分支）：`## <text>`
- `depth >= 2`（二级及更深分支）：`${'  '.repeat(depth - 2)}- <text>`
- 节点备注 `note`（若非空）：
  - `depth <= 1` 的节点：每行输出 `> <line>`（紧跟标题行下方，无缩进）
  - `depth >= 2` 的节点：每行输出 `${'  '.repeat(depth - 1)}> <line>`（相对其所属 `- ` 行再缩进 2 空格）
- 节点文本中的换行符在序列化前折叠为单个空格，前后 trim；节点文本为空时使用占位符 `未命名节点` 防止产出语法非法行。

示例往返效果：

````markdown
```dontskb-mindmap
# 从零写好一篇技术复盘
> 全文控制在 2500 字以内，面向一线研发读者
## 1. 背景与现场
- 线上现象与影响面
  > 放监控截图与受影响接口列表
- 为什么当时没第一时间发现
## 2. 根因拆解
- 直接诱因
- 系统性隐患
## 3. 改进与验证
- 短期止血
- 长期防线
```
````

### 4.3 流式容错与安全上限

- **流式解析（`parseMindMapMarkdown(source, { streaming: true })`）**：
  - 仅用于 Web/Flutter Agent 消息流式输出中。
  - 若尚未闭合 frontmatter（只有开头 `---` 尚未出现闭合 `---`），返回“等待中”以展示加载态。
  - 丢弃最后一行尚未输入文本的残缺前缀（如行尾仅有 `#`、`## `、`- `、`> `），其余已完成行即时成树渲染；若已经产出至少 1 个有效根节点即返回 `ok: true`，让画布随模型吐字实时长出分支。
- **边界限制（TS 与 Dart 解析器严格一致）**：
  - 源码最大字节数：64 KiB（超过拒绝渲染并提示精简）。
  - 最大节点数：250（超过截断并返回明确告警错误或拒绝，**明确规则**：超过 250 个节点或深度超过 10 层时解析返回失败错误，提示拆分导图，防止异常大树拖垮客户端或博客页面）。
  - 单节点 `text` 最大 200 字符；单节点 `note` 最大 1000 字符（超出时截断或校验失败：**明确规则**：解析阶段 `text` 超过 200 字符截断并保留完整语义，避免 AI 偶尔多写几字导致整张图白屏；`note` 超过 1000 字符同理截断，编辑框通过 `maxLength` 提前约束）。
- **XSS 安全**：节点 `text` 与 `note` 永远作为纯文本渲染（`textContent` / React 文本节点 / Flutter `Text`），不启用 `mind-elixir` 的 `allowUndo` 外的富 HTML 注入（禁用 `dangerouslySetInnerHTML` 与节点 HTML 标签解析）。

### 4.4 内存数据结构（TS / Dart 镜像）

```ts
export type MindMapLayout = 'right' | 'left' | 'both';

export interface MindMapNode {
  /** 解析生成的确定性路径 ID（不写入 Markdown 源码，编辑态由会话内稳定 ID 维系） */
  id: string;
  text: string;
  note?: string;
  children: MindMapNode[];
}

export interface MindMapBlockData {
  layout: MindMapLayout;
  root: MindMapNode;
  nodeCount: number;
}
```

---

## 5. 编辑器体验与「从导图到正文」工作流

### 5.1 斜杠菜单插入

- 在 `packages/editor/src/tiptap/slash-items.ts` 的 `media` 分类下新增 `rich-mindmap`：
  - 标签：`思维导图`
  - 描述：`绘制文章大纲与行文思路，支持直接编辑与展开为正文骨架`
  - 关键词：`['mindmap', 'mind-map', 'mind', 'outline', 'swdt', 'nt', 'dg', '思维导图', '脑图', '大纲', '行文思路']`
- `editor-menu-commands.ts` 复用 `insertRichTemplate` 事务（空段落替换并保留原 `blockId`；非空段落后插并分配新 `blockId`；一次撤销可恢复命令），插入默认大纲模板：

```markdown
# 文章主题
## 开篇与问题
- 读者痛点
  > 用一个具体场景引出主题
## 核心展开
- 关键观点一
- 关键观点二
## 总结与行动
- 核心结论
```

### 5.2 画布交互规范（Web 编辑器 & Flutter `editor-host`）

#### 顶部工具栏（沿用 `CodeBlockNodeView` / `NativeCodeBlock` 外框）

- 左侧保留块标识「思维导图」与节点计数（如 `8 个节点`）。
- 右侧操作：
  1. **视图 / 源码切换**（Segmented）：默认进入「视图」态；空块或非法源码自动切到「源码」态或显示可编辑错误提示。
  2. **展开为正文大纲**（仅编辑态可见）：点击后在当前思维导图下方插入正文骨架（见 5.3 节）。
  3. **布局切换**（仅编辑态可见）：在「向右大纲（默认）」与「双向发散」间切换，立即同步回源码。
  4. **更多菜单**（`BlockOptionsMenu`）：复制 Markdown 大纲、导出纯矢量 SVG（**仅 Web 编辑器提供**，对齐现有 Mermaid 范围，不改动 Flutter/Swift/Kotlin 原生保存桥接）、放大编辑（全屏弹窗）、展开/收起内联源码抽屉。
- 画布右下角悬浮轻工具条（Native 磨砂胶囊）：缩小 `-`、缩放比例重置、放大 `+`、适应画布居中、全屏放大编辑。

#### 核心画布操作（由 `mind-elixir` 承接）

- **桌面键鼠**：
  - 单击选中节点；双击或按 `F2` 原地编辑节点文字。
  - `Tab` 新增子节点；`Enter` 新增同级节点（根节点按 `Enter` 同 `Tab` 新增子节点）；`Delete` / `Backspace` 删除选中节点（根节点不可删除）。
  - 鼠标拖拽节点调整同级顺序或挂接到其他父节点。
  - 点击节点展开/收起按钮折叠或展开子树。
  - 画布聚焦时按 `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` 统一路由给外层 ProseMirror 文档撤销/重做栈（详见 5.4 节），避免双撤销栈冲突。
  - 鼠标拖拽画布空白区平移；**普通鼠标滚轮透传给页面垂直滚动**，仅 `Ctrl/Cmd + 滚轮`（及触控板双指捏合）缩放画布。
- **触控端（Android `editor-host` 与移动端 Web，已拍板：支持画布直接编辑）**：
  - 选中任意节点后，画布底部上下文栏显式展示触控节点操作条：**「+ 子节点」「+ 同级」「编辑」「备注」「删除」**（根节点隐藏「+ 同级」与「删除」；按钮热区 >= 36px，窄屏可横向滚动且无横向页面溢出）。
  - **触控滚动仲裁**：嵌在文章流中的思维导图画布**不劫持单指垂直滚动**（单指上下滑动继续顺畅滚动文章），仅响应单击选节点、点击展开/收起钮、底部操作条与双指缩放；点击**「全屏编辑」弹窗**后，再开放完整单指画布平移与节点拖拽重排。

#### 导出纯矢量 SVG（仅 Web 编辑器）

- 不依赖 `mind-elixir` 的 `<foreignObject>` DOM 快照（v6 核心已移除且脱离浏览器易丢文字与 CSS 变量），而是在 `@dontskb/editor/browser/mindmap-svg-export.ts` 基于 `MindMapBlockData` 与当前已解析的实色主题，直接序列化标准纯矢量 `<svg>`（`<rect>` / `<path>` / `<text>`），确保下载的 `.svg` 文件在 Finder、Figma、Keynote 与任意浏览器中独立打开均清晰准确。

#### 节点备注交互

- 画布中带有 `note` 的节点在右侧展示克制的微标记（Native 风格小标记芯片，不把长段落直接撑在节点框内）。
- **底部备注条**：画布底部保留一条低调单行上下文栏（仅当选中节点时激活；无选中时隐藏或仅一行淡字提示「选中节点可按 Tab 加子节点、Enter 加同级或添加备注」）：
  - **编辑态**：展示当前选中节点标题 + 备注输入框（支持多行展开，最大 1000 字符），失焦或防抖 250ms 写回该节点 `note` 并触发序列化保存。
  - **只读态**（只读文档、公开博客、Web Agent）：仅当点击到带有备注的节点时，在画布底部展示该节点的只读备注条（可点击关闭），不遮挡图面。

#### 全屏放大编辑 / 查看弹窗

- 无论编辑器（可编辑）还是公开博客 / Web Agent（只读），均支持点击「放大」按钮打开近全屏弹窗（最大 92vw × 88vh，Native 玻璃圆角 `28px`），共享同一份数据源；在编辑态弹窗中修改的节点与备注实时同步回原文章块，关闭弹窗即保持最新内容。

### 5.3 「一键展开为正文大纲」映射规则

在 `@dontskb/editor/rich-blocks` 中提供纯函数 `mindMapToOutlineBlocks(data: MindMapBlockData): EditorBlock[]`（供 Web 编辑器与 `editor-host` 共用，并完整覆盖单元测试）：

1. **插入位置**：紧跟在当前 `dontskb-mindmap` 块正下方；**保留原思维导图块不变**。
2. **事务与撤销**：使用单次 ProseMirror 事务并调用 `closeHistory` 独立成组，按一次 `Cmd/Ctrl + Z` 可完整撤回所有新插骨架块；每个块生成全新 `blockId`。
3. **层级映射**：
   - `depth === 0`（根节点）：**不插入 `H1`**（DontsKb 页面已有独立标题栏，正文以 `H2` 起章）；若根节点带有 `note`，将其按行拆分为 1 个导语 `paragraph` 插在最前面。
   - `depth === 1`（一级分支）：转为 `heading`（`level: 2`）；若带 `note`，紧跟插入 1 个 `paragraph`。
   - `depth === 2`（二级分支）：转为 `heading`（`level: 3`）；若带 `note`，紧跟插入 1 个 `paragraph`。
   - `depth >= 3`（三级及更深分支）：连续同级节点合并为嵌套 `bulletList`（每个 `listItem` 首段为节点 `text`，若带 `note` 则在同 `listItem` 内追加次级 `paragraph`，子节点作为嵌套 `bulletList`），避免正文出现零碎的 `H4–H6`。
4. **边界与反馈**：
   - 若导图仅有一个无子节点且无备注的根节点，点击后给出轻量提示「先添加分支节点，再展开为正文大纲」，不插入空内容。
   - 插入成功后，工具栏短暂提示「已展开为正文大纲」（2.5 秒恢复），并温和滚动使首个新插入标题进入视口。

### 5.4 画布 ↔ Tiptap 双向同步与事件隔离

这是嵌入式交互组件最容易出隐蔽 bug 的区域，明确规定如下护栏：

1. **统一单一撤销栈（ProseMirror）与回环去重**：
   - 初始化 `mind-elixir` 时显式设置 `allowUndo: false`，禁止维护第二套独立撤销栈。
   - 当焦点在画布内（且不在节点文字 `<input>` / 底部备注输入框内）按下 `Cmd/Ctrl + Z` 或 `Cmd/Ctrl + Shift + Z`（Windows `Ctrl + Y`），拦截并转发给外层 `editor.commands.undo()` / `editor.commands.redo()`；正在编辑输入框文字时交由浏览器原生文本撤销。
   - 画布 `operation` 事件触发时，读取 `mind-elixir` 当前树 → 转为 `MindMapBlockData` → `serializeMindMapMarkdown` 得 `nextSource`。
   - 仅当 `nextSource !== lastSyncedSource` 时：记录 `lastEmittedSource = nextSource`，并通过独立的 `closeHistory` ProseMirror 事务替换当前 `codeBlock` 内部文本（`tr.replaceWith(pos + 1, pos + currentNode.nodeSize - 1, schema.text(nextSource))`），**严格保留原 `blockId` 及所有 `attrs`**。
   - `beginEdit` 进行中不回写，等 `finishEdit` 或结构变动事件触发后立刻写回；备注输入使用 250ms 防抖并在失焦/切视图/卸载前立即 flush，确保草稿与离开保护永不丢最后一次修改。
   - 当外部更新到达（如文档 `Cmd/Ctrl + Z` 撤销/重做、Agent 提案应用、用户切到源码修改后切回视图），若 `node.textContent !== lastEmittedSource`，重新解析并刷新 `mind-elixir` 数据，同时**保存并恢复当前画布缩放比例与平移偏移**，防止撤销时视口跳闪。
2. **事件与 IME 隔离**：
   - Web React NodeView 与 `editor-host` 自定义 NodeView 均对导图画布区域启用精确的 `stopEvent`（当 `event.target` 落在导图画布容器或备注输入区内时返回 `true`，交由画布与原生输入框处理；点击节点外框选中态或外框 resize 手柄仍走原有逻辑）。
   - 同时对 `compositionstart` / `compositionupdate` / `compositionend` 完整隔离，防止中文拼音输入期间 ProseMirror 抢焦点或误触斜杠菜单。
   - 当用户按 `Escape` 退出节点编辑后再按一次 `Escape`（或点击导图外正文），焦点平滑回到外层文档。
3. **生命周期与主题响应**：
   - 组件卸载、切回源码或切换文档时必须调用 `mind.destroy()` 释放内存、拖拽监听与内部历史栈。
   - 监听页面 `data-theme`（及 `prefers-color-scheme`）变化，实时调用 `mind.changeTheme(...)` 切换浅/深色主题，不重建实例、不丢失缩放位置。

---

## 6. 视觉与双体系主题规范（工作区 Native vs 公开博客蓝灰）

严格遵循仓库双视觉隔离规则，彻底覆盖 `mind-elixir` 默认多彩风格，并通过独立按需样式文件 `packages/editor/src/browser/mindmap.css` 的中性 CSS 变量 `--kb-mm-*` 由各端显式注入主题。桌面端与移动端细节以两张 Stitch 视觉稿为参考基线（低对比细点阵画布、单色温润灰曲线、选中态暖琥珀浅底墨字、底部上下文备注与触控条）：

### 6.1 工作区（Web、Flutter `editor-host`、Flutter 原生 Agent）—— Native 体系

| 元素 | 浅色主题（Light） | 深色主题（Dark） | 令牌映射来源 |
| --- | --- | --- | --- |
| 外框与画布底色 | 实感阅读纸面（暖白 `#fbfbfa`）+ 极淡点阵 | 深黑曜石纸面（`#151518`）+ 极淡点阵 | `--kb-mm-bg: var(--kb-reading-surface-solid)` |
| 根节点卡片 | 实色纸面 + 柔细边框 + 600 墨色文字 | 深纸面 + 细边 + 600 浅白文字 | `var(--kb-reading-surface-solid)` / `var(--kb-line-strong)` / `var(--kb-ink)` |
| 一级分支节点 | 纸面底 + `0.5px` 细线描边 + 500 墨色 | 深纸面 + 细线描边 + 500 字重 | `var(--kb-reading-surface-solid)` / `var(--kb-hairline)` / `var(--kb-ink)` |
| 次级分支节点 | 轻纸面或悬停凹槽 + 400 字重 | 同左 | `var(--kb-ink)` / `var(--kb-ink-2)` |
| 分支连线 | 统一低饱和细灰曲线（不花哨分色） | 深灰细曲线 | `var(--kb-hairline)` / `var(--kb-ink-3)` |
| 选中态 / 聚焦高亮 | 暖琥珀细描边 + 轻柔琥珀淡底（文字保持 `--kb-ink`，严禁白字配黄） | 同左 | `var(--kb-amber)` / `var(--kb-accent-soft)` / `var(--kb-ink)` |
| 字体 | 系统无衬线（SF Pro / PingFang SC） | 同左 | `var(--kb-font-ui)` |
| 圆角 | 外框 `24px`（`rounded-kb-tile`），节点 `8px`（`rounded-kb-ribbon`），胶囊工具条 `9999px` | 同左 | `DESIGN.md` 圆角家族 |

### 6.2 独立公开博客（`backend/blog/frontend`）—— 独立蓝灰阅读体系

公开博客不套用工作区 Native 暖琥珀外观，与 `backend/blog/frontend/src/lib/mermaid.ts` 中的 `BLOG_THEME_VARIABLES` 保持同一蓝灰克制色板，由 `reader.ts` 显式注入 `BLOG_MINDMAP_THEME`：
- **Light**：画布 `#fafcfd`，根节点底 `#dbe8ee` / 描边 `#54839b` / 字 `#18232b`，分支底 `#eff4f7` / 边 `#c7d6df`，连线 `#54839b`，选中强调 `#54839b`。
- **Dark**：画布 `#202a34`，根节点底 `#253949` / 描边 `#789aaf` / 字 `#e5ebf0`，分支底 `#171f27` / 边 `#364a5b`，连线 `#a0c4d8`，选中强调 `#a0c4d8`。

- **默认高度与外框缩放**：
  - 未指定 `blockHeight` 时，编辑器与博客采用有界默认高度 `380px`（Web Agent 气泡内 `320px`，Flutter Agent 内 `280px`），超出时可通过画布拖拽/缩放或点击放大弹窗浏览。
  - 在编辑器中拖拽现有 `ImagePresentationFrame` 调整 `widthPercent`（20–100%）与 `blockHeight`（160–1600px）时，通过 `ResizeObserver` 通知画布自动适应并重新居中。

---

## 7. 多端架构与文件改动地图

### 7.1 `@dontskb/editor`（核心数据、转换与浏览器适配）

- `packages/editor/package.json`：新增依赖 `mind-elixir`（锁精确版本，MIT，零传递依赖）。
- `packages/editor/src/rich-blocks.ts`：
  - 将 `'dontskb-mindmap'` 加入 `DONTSKB_RICH_BLOCK_LANGUAGES`、`RICH_BLOCK_LABELS`、`RICH_BLOCK_FORMAT_HINTS`。
  - 导出 `MindMapLayout`、`MindMapNode`、`MindMapBlockData`、`parseMindMapMarkdown`、`serializeMindMapMarkdown`、`mindMapToOutlineBlocks`。
  - `parseRichBlock` 新增 `dontskb-mindmap` 分支（并接受可选 `{ streaming?: boolean }`）。
- `packages/editor/src/browser/mindmap-adapter.ts`（新增）：
  - 通过动态 `import('mind-elixir')` 懒加载引擎，隔离第三方类型，导出框架无关控制器 `mountMindMapCanvas(container, options)`（支持 `editable`、`data`、`theme`（显式注入 `MindMapThemeTokens`，内置 `resolveWorkspaceMindMapTheme(container)` 供工作区使用，博客由调用方显式传入蓝灰令牌）、`onChange`、`onSelectNode`、`onUndo`、`onRedo`、`fit()`、`zoomIn()`、`zoomOut()`、`setLayout()`、`addChild()`、`addSibling()`、`beginEditSelected()`、`removeSelected()`、`updateSelectedNote()`、`destroy()`）。
  - 内部显式设置 `allowUndo: false`，并负责保存/恢复外部刷新时的视口缩放与平移矩阵。
- `packages/editor/src/browser/mindmap-svg-export.ts`（新增）：
  - 基于 `MindMapBlockData` 与当前实色主题令牌的纯矢量 `<svg>` 序列化器（仅 Web 编辑器按需调用，不依赖 `<foreignObject>`）。
- `packages/editor/src/browser/mindmap.css`（新增，并在 `packages/editor/package.json` `exports` 导出 `./browser/mindmap.css`）：
  - 思维导图容器、底部备注条/触控操作条、悬浮缩放胶囊与 `mind-elixir` 中性外观覆盖规则（仅消费 `--kb-mm-*` 中性变量，**绝不写入 `rich-blocks.css`**）。
- `packages/editor/src/browser/syntax-languages.ts`：注册 `'dontskb-mindmap'`（复用 `common.markdown!`）。
- `packages/editor/src/tiptap/slash-items.ts` & `editor-menu-commands.ts`：新增 `rich-mindmap` 斜杠项与大纲模板。
- `packages/editor/tests/fixtures/rich-blocks-v1.json`：新增 `dontskb-mindmap` 有效样例（纯标题、混排列表+备注、`layout: both`、流式残缺行）与无效样例（空内容、超节点数上限）。

### 7.2 `apps/web`（Web 工作区、只读正文与 Web Agent）

- **样式边界守卫**：**不新增任何 `.css` 文件**；`mind-elixir/style.css` 与 `@dontskb/editor/browser/mindmap.css` 均随懒加载的 `mindmap-adapter.ts` 动态按需加载（拆入独立异步 chunk，既不碰 `apps/web/src` 的 1500 行 CSS 守卫，也不增加无导图页面的首屏包体积）。
- **组件封装**：新增 `apps/web/src/features/rich-blocks/mindmap-block.tsx`（在 `apps/web/src/features/rich-blocks/` 内，零新增跨 feature 边界依赖，无需改动 `feature-boundaries.json`）：
  - 封装懒加载状态、画布挂载、悬浮缩放/居中/放大控件、底部节点备注条 + 移动端触控编辑按钮条与全屏弹窗。
  - 同时支持编辑器传入 `editable` + `onSourceChange` + `onUndo` + `onRedo` + `onExpandToOutline` 与只读模式（`RichBlockView`）。
- `apps/web/src/features/rich-blocks/rich-block-view.tsx`：分派 `dontskb-mindmap` 到 `MindMapBlock`（传递 `streaming` 状态，并在 `streaming` 且已有部分节点时直接渲染渐进导图）。
- `apps/web/src/features/editor/node-views/code-block-node-view.tsx`：
  - 针对 `dontskb-mindmap` 透传编辑回写回调、文档撤销/重做路由、「展开为正文大纲」事务、布局切换与纯矢量 SVG 导出；
  - 完善 `stopEvent` / 事件隔离与源码抽屉标签（显示 `N 行大纲` 而非 `N 行 JSON`）。
- `apps/web/src/features/personal-agent/messages/markdown-code-block.tsx`：为 `dontskb-mindmap` 配置图标（`GitBranch` / `Network`）并复用 `InteractiveVisualCodeCard`（支持流式渐进展示、视图/源码切换、复制大纲）。
- `apps/web/src/features/documents/read-only-document-content.tsx`：自动经由 `RichBlockView` 支持只读交互查看。

### 7.3 `apps/editor-host`（Flutter macOS & Android 内嵌编辑器）

- 新增 `apps/editor-host/src/mindmap-entry.ts`：引入 `mountMindMapCanvas` 与内联样式注入，挂载全局按需入口 `window.dontskbMindMapMount`。
- `apps/editor-host/vite.optional.config.ts` & `package.json`：新增 `DONTSKB_EDITOR_FEATURE=mindmap` 构建步骤，输出独立 `../flutter_client/assets/editor/mindmap.js`，仅当打开的文档含 `dontskb-mindmap` 时动态加载。
- `apps/editor-host/src/code-block.ts`：对 `dontskb-mindmap` 走懒加载交互画布分支（支持编辑回写、统一文档撤销/重做、底部备注条与触控端节点操作条、缩放居中、布局切换、「展开为大纲」按钮及 `stopEvent` 隔离；对齐 Mermaid，不提供导出 SVG）。

### 7.4 `backend/blog/frontend`（公开博客与桌面发布预览）

- `backend/blog/frontend/src/lib/reader.ts`：
  - 当检测到 `.prose pre > code` 语言为 `dontskb-mindmap` 时，动态 `import('@dontskb/editor/browser/mindmap-adapter')` 挂载只读交互思维导图（不含导图的博客文章零增量加载）。
  - 接入博客现有主题切换（`readerTheme()`）监听与全屏放大查看，底部保留「查看源码」折叠区，源码无效时展开兜底提示。
  - `preview-content.ts` 复用 `enhanceContent`，桌面端发布预览自动生效。

### 7.5 `backend/agent`（写作助手提示词）

- `backend/agent/src/main/resources/agent-prompts/reference/rich-blocks.md`：新增 `dontskb-mindmap` 条目，简明说明适用场景（构思文章大纲、拆解行文思路、总结知识脉络）与极简 Markdown 大纲格式（`#` 根、`##` 一级分支、`-` 缩进子分支、缩进 `>` 备注，可选 frontmatter `layout: right|both`）。
- 同步更新提示词/读取相关单元测试（如 `CandidateReadTest`）。

### 7.6 `apps/flutter_client`（Flutter 原生 Agent 对话）

- `apps/flutter_client/lib/features/agent/rich_blocks/rich_block_schema.dart`：
  - 加入 `'dontskb-mindmap'`、中文标签「思维导图」、格式提示；
  - 实现与 TS 完全对等的 `MindMapBlockData` / `MindMapNode` 及 `parseMindMapMarkdown`（含 `streaming` 容错与同样边界校验）。
- 新增 `apps/flutter_client/lib/features/agent/rich_blocks/rich_mindmap_block.dart`：
  - 纯原生 Flutter 树形布局组件：递归计算子树高度，使用 `CustomPaint` 绘制平滑三次贝塞尔连线，节点采用 Native 风格卡片与圆角，置于 `InteractiveViewer`（支持手势双指缩放、拖拽平移与重置居中）。
  - 点击节点展开/收起子树；带备注节点展示轻图标，点击在底部显示只读备注条；支持全屏 `Dialog` 放大浏览。
  - 流式输出时直接增量渲染已解析出的节点树，无节点时展示既有加载态。
- `rich_block_view.dart` & `agent_rich_code_block.dart`：接入 `RichMindMapBlock` 分发与图标。

---

## 8. 架构与产品已拍板决定清单

以下细节均已完成对齐与实现可行性审查收口：

1. **默认布局方向与双向分配**：默认 `layout: right`（自左向右逻辑大纲，省略 frontmatter）；切换为 `both`（双向发散）时，TS 与 Dart 统一采用确定性平衡左右分配（前 `ceil(n/2)` 放右侧，其余放左侧），不在 Markdown 源码中引入左右标记。
2. **源码严格防丢字（选项 3A）**：非流式模式下遇到既非 frontmatter、标题、列表、备注、空行或注释的普通非空行，统一判为格式错误并提示具体行号，保留源码可见，绝不静默丢字。
3. **「展开为正文大纲」不插 H1、不删原图**：根节点标题不重复生成 H1（避免与页面顶部标题重复），一级分支→`H2`，二级→`H3`，三级及以下→嵌套无序列表，节点备注→紧跟段落；原思维导图保留在上方，整次插入为独立可撤销事务。
4. **单一撤销栈（ProseMirror）**：关闭 `mind-elixir` 内置 `allowUndo`，画布内撤销/重做统一路由至外层 ProseMirror 文档历史，外部同步刷新时保持当前画布缩放与平移位置不跳闪。
5. **移动端触控编辑与滚动仲裁（选项 1A）**：普通滚轮与移动端正文内单指滑动绝不劫持页面垂直滚动；触控端在底部上下文栏提供显式节点编辑按钮（`+ 子节点`/`+ 同级`/`编辑`/`备注`/`删除`），点开「全屏编辑」弹窗后再开放单指画布平移与拖拽重排。
6. **纯矢量 SVG 导出仅限 Web（选项 2A）**：对齐现有 Mermaid 范围，仅 Web 编辑器提供导出 SVG（基于 `MindMapBlockData` 直接生成纯矢量 `<svg>`，不依赖 `<foreignObject>`，不改动 Flutter/Swift/Kotlin 原生桥接）。
7. **双视觉体系与独立按需 CSS**：工作区采用 Native 暖白/黑曜石 + 克制琥珀主题；公开博客严格沿用独立蓝灰阅读体系；样式收口在 `@dontskb/editor/browser/mindmap.css` 随适配器按需加载，不碰 `rich-blocks.css` 与 `apps/web/src` 样式守卫。
8. **节点备注展示与规模上限**：画布节点上只展示轻标记，正文在底部备注条读写；单节点超 200 字或备注超 1000 字温和截断，单图超过 250 节点或超过 10 层拒绝渲染并提示拆分。

### 留给实施者决定的工程细节

- `mind-elixir` 的精确版本锁定（选最新稳定 MIT `v5.x`/`v6.x` 并核实 `style.css` 导出路径与 `destroy()` 签名）。
- 画布缩放步进比例、最小/最大缩放比（建议 `0.4x – 2.0x`）、回写去抖具体毫秒值（建议 150–250ms）。
- Flutter `RichMindMapBlock` 的内部节点卡片宽高测算策略、贝塞尔曲线曲率系数与 `InteractiveViewer` 边界留白。
- 单元测试与 Playwright E2E 的具体组织拆分与 mock 方式。

---

## 9. 验证与文档同步计划

1. **共享包单测**：`corepack pnpm --filter @dontskb/editor test && corepack pnpm --filter @dontskb/editor check`（覆盖 Markdown 大纲解析/序列化往返、多根/无标题宽容归一化、流式残缺行、250 节点与 10 层边界、`mindMapToOutlineBlocks` 转换、共享 `rich-blocks-v1.json` 校验）。
2. **Web 单测与守卫**：`corepack pnpm --filter @dontskb/web test`（重点覆盖 `style-boundaries.test.ts`、富块渲染、编辑器代码块视图、Agent 流式卡片）与 `corepack pnpm test:tooling`（核验 `feature-boundaries.json`）。
3. **真实浏览器 E2E**（满足 `AGENTS.md` 对输入事件、焦点、选区与保存顺序变更的真实浏览器证据要求）：
   - 斜杠菜单插入 `思维导图` → 键盘流新增子节点/同级节点 → 修改节点文字与备注 → 验证中文组合输入（IME）不误触发外层编辑器 → 验证刷新/重开后草稿与持久化完整还原；
   - 点击「展开为正文大纲」→ 验证下方生成 `H2`/`H3`/列表/备注段落且一次撤销完整回滚；
   - 验证「视图 / 源码」双向同步与普通滚轮不劫持页面滚动。
4. **`editor-host` 构建与测试**：`corepack pnpm --filter @dontskb/editor-host build && corepack pnpm --filter @dontskb/editor-host check && corepack pnpm --filter @dontskb/editor-host test`（验证 `mindmap.js` 独立打包产出与按需加载）。
5. **公开博客前端验证**：`corepack pnpm --filter @dontskb/blog test && corepack pnpm --filter @dontskb/blog build`（验证只读思维导图渲染、源码兜底与主题响应）。
6. **后端 Agent 提示词单测**：在 `backend/` 运行相关提示词契约测试（如 `PromptResourceContractTest`、`CandidateReadTest`）。
7. **Flutter 端测试**：`cd apps/flutter_client && flutter test test/features/agent/rich_blocks_test.dart`（核验 Dart 解析器与 `packages/editor/tests/fixtures/rich-blocks-v1.json` 100% 对齐及 `RichMindMapBlock` Widget 渲染、折叠与流式态）。
8. **文档同步**：实现阶段同步更新 [docs/content-contracts.md](../../content-contracts.md)（登记 `dontskb-mindmap` 契约）与 [docs/user-guide.md](../../user-guide.md)（补充思维导图大纲与展开正文说明）。
