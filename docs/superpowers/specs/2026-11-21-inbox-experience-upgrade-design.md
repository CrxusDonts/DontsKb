# 收集箱体验升级设计（Slice 1–3）

> 日期：2026-11-21
> 状态：已实现（Slice 1–3）
> 相关文档：[产品与工程共识](../../product.md) · [收集箱使用说明](../../capture-cards.md) · [收集 API](../../captures-api.md) · [鼠尾草设计系统](../../design/design-system.md) · [Agent 运行协议](../../agent-runtime.md)

## 1. 背景与产品定位

DontsKb 收集箱当前的工程底座已经较完备（本机 IndexedDB 草稿、幂等 `clientOperationId`、CAS `baseRevision`、受控网页元数据抓取、事务化预览/确认回执与单卡 Agent 入口），但日常使用仍明显存在“数据库表单感”：

1. **输入断层**：顶部 `QuickCaptureBar` 不支持直接粘贴截图或拖入文件，点附件即跳出大弹窗；不支持轻量 `#标签`。
2. **列表同质**：想法（`note`）、链接（`link`）、摘录（`quote`）、图片（`image`）全部压成同一种 `54px` 小图标行；列表未展示已关联页面数，缺少时间分组与视觉记忆点。
3. **分拣成本高**：列表无悬停快捷动作；紧凑详情底部仅露出“用 Agent 整理”，高频的“归档”“关联已有页面”藏在 `...` 折叠菜单中。
4. **整理断层**：批量选中卡片无法直接交给 Agent 综合整理；打开卡片时系统不提示知识库里可能相关的已有页面。

### 1.1 新定位

收集箱定位为 **“碎片收容所 + 顺手分拣台 + AI 整理中枢”**（融合 Karakeep / Memos / flomo / mymind 的长处，守住 DontsKb 安静写作工作区的边界）：

- **80% 的碎片“小垃圾”**（随手截图、链接、摘录、闪念）：零摩擦丢进来，扫一眼就能看清是什么，用标签与搜索随时找回，不需要的鼠标悬停点一下即可归档或清理，不强迫全部写成长文。
- **20% 的高价值碎片**：按推荐一键关联到已有页面，或勾选多张直接交给内置 Agent 综合起草为正式知识文章（仍经审批入库）。
- **暂不纳入本期**：网页正文全量抓取/离线阅读器/网页划线同步；独立键盘分拣快捷键体系（`J/K/E` 等，仅保留现有标准 `Escape` 与浏览器无障碍焦点导航）；具体 IM 机器人（Telegram / 飞书 / 企业微信）实现延后，但契约预留扩展位（见第 6 节）。

### 1.2 不可突破的工程与体验底线

- **原文不可变**：`rawText`、`sourceUrl` 与初始 `assetIds` 创建后保持不可替换；`#标签` 作为独立元数据存储，不破坏性修改或剥离原文。
- **状态与可靠性优先**：继续沿用本机草稿持久化、未知结果同 `operationId` 重试、离开保护、CAS 修订冲突检测及受控撤销条（`CaptureUndoNotice`）。
- **隐私与安全边界**：不自动从客户端请求远程网页封面图或远程 favicon；私有图片继续走授权 `useProtectedImage`。
- **设计系统一致**：全部使用 `@dontskb/ui/kit/*` 组件与 `kb-*` / `--kb-*` token，不写裸色值；触控端保留 `pointer-coarse:min-h-11`；尊重 `prefers-reduced-motion` 与 IME 组合输入（`isImeComposing`）。

### 1.3 Stitch 交互与视觉稿

已归档至 DontsKb 现有 Stitch 项目（`Personal Knowledge Base Platform`，`466346895814793227`）：

| 编号 | 画面名称 | 覆盖切片与核心交互 | Stitch 画布链接 |
| --- | --- | --- | --- |
| **C10** | 收集箱工作台 · 差异化卡片流与极速分拣 (桌面 1440px) | Slice 1–2：侧栏 `#标签`、顶部内联贴图/标签快捷录入、时间分组与 4 类差异卡片、悬停快操条、详情重复链接提示 / 可能相关页面 / 底部外露关联与归档 | https://stitch.google.com/projects/466346895814793227?node-id=a93f029f80a5412cb2158eb6a65c0eb2 |
| **C11** | 收集箱批量分拣 · 勾选多卡交给 Agent 综合整理 (桌面 1440px) | Slice 3：多卡勾选态、底部浮动批量条高亮“用 Agent 整理”、右侧多卡附带上下文芯片（`3/5`）、Agent 综合起草与待确认文章提案卡片 | https://stitch.google.com/projects/466346895814793227?node-id=0521fcebf1254ecdb4ef29066c70915f |
| **C12** | 收集箱暗色模式 · 暗色视觉与撤销条校准 (桌面 1440px) | Slice 1–2 Dark：仅采纳暗色鼠尾草 token 与底部受控撤销胶囊参考；画面中的 `?` 快捷键浮层与键盘分拣已取消，不予实现 | https://stitch.google.com/projects/466346895814793227?node-id=83c38afe1c8c46b19d82ded81014a6e8 |

---

## 2. 三个切片总览

| 切片 | 目标 | 改动层 | 数据库迁移 | OpenAPI 同步 |
| --- | --- | --- | --- | --- |
| **Slice 1** | 列表按类型差异呈现、时间分组、悬停快操、详情外露高频按钮、操作后自动前进 | 纯前端（`apps/web/src/features/captures`） | 无 | 无 |
| **Slice 2** | 快速栏内联粘贴截图与拖拽上传 + `#标签` 录入/筛选/编辑体系 | 前端 + `backend/capture` | `V8__capture_tags.sql` | 需要 |
| **Slice 3** | 批量勾选交给 Agent 综合整理 + 详情页“可能相关页面”一键关联 + 重复链接提示 | 前端 + `backend/capture` + `apps/web/src/features/personal-agent` | 无 | 需要 |

---

## 3. Slice 1：列表视觉分化、悬停快操与顺手详情操作

Slice 1 完全在 Web 端完成，无需后端接口或数据库改动，优先消除日常浏览与清理的粗糙感。

### 3.1 按内容形态差异渲染卡片（`capture-card.tsx`）

保留统一的 `14px` 圆角、`border-kb-line` 描边、选中高亮与阅读当前态（`bg-kb-tint/50`），但根据 `capture.kind` 区分内部信息排布，替代千篇一律的 `54px` 灰图标块：

| 卡片种类 | 视觉呈现 | 信息优先级 |
| --- | --- | --- |
| **`image`（图片）** | 当 `assetIds.length > 0` 时，去掉左侧小方框，在卡片内容区展示横向圆角缩略图条（单图高 `88px` 最大宽 `160px`；多图最多展示 3 张 `68×68` 网格，第 3 张叠加 `+N` 角标）。无文字且无自定义标题时不展示重复占位摘要。 | 图片缩略条 → 用户标题/备注或文字 → 元信息 |
| **`note`（想法）** | 去掉左侧 `54px` 灯泡占位块，直接以安静的文本流呈现。有 `userTitle` 时显示 1 行加粗标题 + 最多 3 行正文；无标题时直接显示最多 4 行正文，让短闪念在列表中即可读完。 | 标题（若有）→ 原文/备注（3–4 行）→ 元信息 |
| **`quote`（摘录）** | 去掉左侧方框，正文左侧增加 `2px` `border-kb-primary/45` 引文竖线与轻微左内距，展示最多 3 行摘录文本；若有用户备注，在引文下方以次级文字单行展示。 | 引文竖线 + 摘录 → 备注（若有）→ 来源域名与时间 |
| **`link`（链接）** | 左侧保留紧凑 `36×36` 站点识别徽标（使用 `sourceHostname` 首字母或 `Link` 图标，不请求远程 favicon），右侧显示主标题（1 行）+ 网页摘要/用户备注（最多 2 行）+ 域名标识；右上角保留外链按钮。 | 标题 → 摘要/备注 → 域名 · 来源 · 时间 |

**元信息行补齐**：
- 真正渲染已存在的 `activeCaptureDocumentCount(capture)`：当 `count > 0` 时显示轻量 `kb-tint` 胶囊（`已关联 N 篇`，若只有 1 篇且 `documentLinks` 存在则直接展示首篇截断标题）。
- 存在 `capture.note` 且正文主区域未展示备注时，附加极简备注小图标提示。
- 网页预览状态为 `pending` 时在链接卡片元信息行显示极轻的“读取网页信息中…”，避免空白标题显得像坏掉。

### 3.2 列表时间分组（`capture-inbox.tsx`）

- 在渲染层按本机时区自然日对已加载卡片做轻量分组：`今天`、`昨天`、`本周`、`本月`、`更早`。
- 分组标题采用 `11.5px`、`text-kb-fg-faint` 轻文字行（带 `sticky` 视觉克制或不吸顶，避免遮挡批量条），仅渲染有条目的分组。
- **不改变数据顺序和列表节点 key**（依然严格按 `capture.id` 稳定渲染，继续满足 `useCaptureListMotion` 与详情开关不跳动约束）。

### 3.3 卡片悬停快捷操作（Hover Triage）

- 桌面精指针（`@media (hover: hover) and (pointer: fine)`）下，卡片悬停或内部 `focus-within` 时，在右上角浮现实色轻量工具条（`bg-kb-surface border border-kb-line rounded-full shadow-kb-card`），均使用 kit `IconButton` + 纯中文 `Tooltip`（不塞快捷键提示字母）：
  - **未整理 / 已整理**：`归档`、`关联页面`、`移入回收站`。
  - **已归档**：`恢复到收集箱`、`移入回收站`。
  - **回收站**：`恢复到收集箱`。
- 触屏设备（`pointer-coarse`）不展示悬停浮层，避免误触与拥挤，保持点开详情或勾选批量条。
- 单条悬停“归档 / 恢复 / 移入回收站”均走现有 `batch` 或 `detailApi.trash/restore` 路径：
  - `frozen` 或当前卡片有未保存表单修改（`guard()` 拦截）时禁用或先提示确认。
  - 若操作对象正是当前在详情面板打开的卡片，操作成功后触发 **自动前进（Auto-advance）**：自动选中列表中的下一张卡片（若为末条则选中上一张，若列表已空则关闭详情面板），减少来回移动鼠标。
  - 移入回收站沿用 `CaptureUndoNotice`（5 秒撤回）；归档操作通过 `ToastNotice` 提供“已归档 · 撤销”回执（调用 `unarchive` 恢复原 `archivedFrom` 状态）。

### 3.4 紧凑详情面板底部外露高频动作（`capture-detail.tsx`）

当前紧凑详情（`compact=true`）底部仅露出“用 Agent 整理”，归档和关联均藏在 `...` 菜单。调整如下：

- **非编辑态（未归档且未回收）**：
  - 主按钮：`用 Agent 整理`（`variant="primary"`，`flex-1`）。
  - 外露图标按钮 1：`关联已有页面`（`Link2` + Tooltip `关联页面`）。
  - 外露图标按钮 2：`归档`（`Archive` + Tooltip `归档`）。
  - `...` 更多菜单保留：`直接生成文章预览`、`追加到…`、`移入回收站`。
- **编辑态 / 已归档 / 回收站**：保持现有按钮布局不变。

### 3.5 界面精简边界

- 顶部工具栏不增加 `?` 快捷键入口按钮，也不新增独立快捷键帮助浮层。
- 仅保持浏览器原生无障碍焦点顺序以及现有的 `Escape` 关闭详情/弹窗/清空多选行为。

---

## 4. Slice 2：零摩擦输入（内联贴图/拖拽）与 `#标签` 体系

Slice 2 解决“随手丢截图/碎片总被打断”以及“小垃圾堆多了按主题找不回来”两个核心痛点。

### 4.1 快速收集框内联贴图与拖拽（`quick-capture-bar.tsx`）

现状问题：点击回形针会触发 `expand()` 弹出完整 `CaptureComposer` Modal；粘贴截图和拖拽文件完全无响应。

改造方案：
1. **剪贴板直接贴图（`onPaste`）**：
   - 监听 `Textarea` 的 `paste` 事件，扫描 `clipboardData.items` 中 `kind === 'file'` 且 `type.startsWith('image/')` 的条目。
   - 若仅有图片，调用 `event.preventDefault()`；若同时包含文字和图片，保留文字粘贴并并发启动图片上传。
   - 若粘贴后总图片数（`assetIds.length + uploads.length + incoming.length`）超过 `20`，给出明确错误提示并不截断已有内容。
2. **拖拽文件内联上传（`onDragOver` / `onDrop`）**：
   - 快速收集框容器响应文件拖拽，拖入期间显示轻高亮描边与“松开以添加图片”提示；仅接收 `image/*`，非图片文件提示“暂仅支持图片附件”。
3. **内联缩略图预览条**：
   - 有已上传或上传中图片时，在输入框与底部操作行之间渲染紧凑的水平缩略图条（`48×48` 圆角图）：
     - 上传中：半透明遮罩 + 小型 `LoaderCircle`；
     - 上传失败：红色边框 + 点击重试按钮；
     - 已完成：使用本地 `URL.createObjectURL`（来自 `completedUploads`）或 `useProtectedImage(assetId)` 渲染，右上角提供单个 `×` 移除按钮。
   - 复用 `createAssetApi`、`useCaptureSubmission` 与现有 `CaptureStore`（IndexedDB 草稿结构完全兼容，跨标签页冲突与未完成上传恢复逻辑不变）。
4. **操作行按钮分工**：
   - 左侧 `Paperclip` 图标按钮改为直接唤起隐藏的 `<input type="file" accept="image/*" multiple>`（选完直接内联上传，不跳弹窗）。
   - 新增次级小图标按钮 `SlidersHorizontal` / `Maximize2`（Tooltip：`添加标题或备注`），按需展开完整 `CaptureComposer` Modal，保留完整表单路径。

### 4.2 `#标签` 交互与非破坏性解析规范

**核心原则**：遵守 DontsKb“原文不可变”底线，**绝不从 `rawText` 自动删除 `#xxx`**，避免误伤 Markdown 标题、URL 锚点、十六进制色值或代码片段。

#### 4.2.1 行内识别规则（客户端辅助提取）
- 仅在快速收集框编辑时实时扫描 `rawText`，提取候选标签供用户确认：
  - 匹配前提：`#` 位于行首或空白字符之后；
  - 标签名：紧跟 `#` 的 1–50 个非空白字符，排除常见中英文句末标点（`.,;:!?，。；：！？()（）[]【】"'`）与 `/`；
  - 排除误报：纯十六进制颜色（如 `#fff`、`#3f7a5e`）、纯数字编号（如 `#123`）、URL 中的 `#fragment`（因前面不是空白，天然被规则排除）。
- 识别到的候选标签以可取消芯片形式出现在输入区底部（例如 `#设计 ×`），用户也可随时点 `+ 标签` 按钮从已有标签列表联想选择或输入新标签。
- 手动添加/取消的标签状态随草稿保存在本机 `CaptureDraft.tags`（IndexedDB 向前兼容，缺省为空数组）。

#### 4.2.2 卡片展示、筛选与编辑
- **卡片列表**：若卡片带标签，在元信息行下方或末尾展示最多 3 个紧凑圆角标签（`#tag`，超出显示 `+N`）；点击标签直接按该标签筛选列表。
- **侧栏（`InboxSidebar`）**：在“来源”筛选区下方新增“标签”区块，加载本人使用中的标签与计数（默认展示高频前 12 个，超出可展开/搜索），支持单选筛选并同步到 URL 查询参数 `?tag=...`。
- **详情面板（`CaptureDetail`）**：在“关联页面”上方新增“标签”区块，支持随时通过 Popover/Combobox 增删标签（实时走 `PATCH /api/v1/captures/{id}` + `baseRevision`，与标题/备注编辑解耦或共用保护）。

### 4.3 数据库增量迁移设计（`V8__capture_tags.sql`）

仅新增增量迁移，不修改已有 `V1`–`V7`。表结构与约束严格对齐现有 `knowledge_tags` / `knowledge_document_tags` 与 `captures` 复合外键规范：

```sql
CREATE TABLE public.capture_tags (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tags_pkey PRIMARY KEY (id),
    CONSTRAINT capture_tags_id_owner_id_key UNIQUE (id, owner_id),
    CONSTRAINT capture_tags_owner_id_fkey FOREIGN KEY (owner_id)
        REFERENCES public.identity_accounts(id),
    CONSTRAINT capture_tags_name_check CHECK (
        char_length(btrim(name)) >= 1
        AND char_length(name) <= 50
        AND name !~ '[[:cntrl:][:space:]]'
    )
);

CREATE UNIQUE INDEX capture_tags_owner_name_idx
    ON public.capture_tags USING btree (owner_id, lower((name)::text));

CREATE TABLE public.capture_tag_links (
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    tag_id character varying(36) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tag_links_pkey PRIMARY KEY (owner_id, capture_id, tag_id),
    CONSTRAINT capture_tag_links_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_tag_links_tag_fkey FOREIGN KEY (tag_id, owner_id)
        REFERENCES public.capture_tags(id, owner_id) ON DELETE CASCADE
);

CREATE INDEX capture_tag_links_owner_tag_idx
    ON public.capture_tag_links USING btree (owner_id, tag_id, capture_id);
```

**边界说明**：
- 收集箱标签与正式知识库 `knowledge_tags` 物理隔离：碎片“小垃圾”的临时标签（如 `#待看`、`#周末买`、`#灵感`）不会污染知识库与个人博客标签；两者遵循各自模块边界。
- 卡片移入回收站或归档时保留标签关联；`GET /api/v1/captures/tags` 统计计数只计未回收（`trashed_at IS NULL`）卡片，避免回收站条目误导筛选。
- 每张卡片最多 `20` 个去重标签；标签名按 `trim` 后大小写不敏感去重，复用本人已存在标签的原大小写；孤立无引用标签不在列表接口返回（可选后续清理，不做破坏性级联删除）。

### 4.4 后端 OpenAPI 契约增量（Slice 2）

修改服务端权威 OpenAPI（`backend/backend-app/src/main/resources/static/openapi.yaml` 及 `backend/docs/contracts/capture-openapi.yaml`），并执行 `corepack pnpm --filter @dontskb/api-client backend:generate` 同步镜像与类型：

| 接口 / Schema | 变更内容 | 约束与幂等说明 |
| --- | --- | --- |
| `Capture` | 新增必填 `tags: string[]`（`maxItems: 20`，每项 `1..50` 码点） | 列表分页查询一次批量加载，避免 N+1 |
| `CaptureCreateRequest` | 新增可选 `tags: string[]`（默认 `[]`，`maxItems: 20`） | 规范化排序后纳入幂等 `request_hash` 计算；同 `clientOperationId` 异 `tags` 返回 409 `operation_conflict` |
| `CaptureEditRequest` | 新增可选 `tags: string[]`（`maxItems: 20`） | 省略保持原值，传数组则 CAS 整集合替换；与 `userTitle`/`note` 合计仍满足 `minProperties: 2`（含 `baseRevision`）；回收卡片拒绝编辑 |
| `GET /api/v1/captures` | 新增可选 query 参数 `tag`（`maxLength: 50`） | 忽略大小写精确匹配，与 `organizationState` / `kind` / `source` / `q` / `trashed` 共同生效 |
| `GET /api/v1/captures/tags` | **新增只读接口**，返回 `{ items: [{ name, count }] }` | 仅返回本人至少关联 1 张未回收卡片的标签，按 `count DESC, lower(name) ASC`，上限 200 条 |
| `CaptureSearchApi` | 全局搜索匹配范围补充标签名 | 与现有标题(3) > 备注(2) > 原文/来源(1) 评分保持兼容，标签命中按权重 2 计入 |

---

## 5. Slice 3：批量 Agent 整理 + 推荐关联页面 + 重复链接提示

Slice 3 把 DontsKb 最强的既有能力（Personal Agent 与知识库检索）接进收集箱整理流，不引入新的大模型常驻成本或复杂后台任务。

### 5.1 批量选中 → 交给 Agent 综合整理

#### 5.1.1 既有后端能力核查
经核查当前服务端 OpenAPI（`AgentCreateTask`）与 `backend/agent` 代码：
- `POST /api/v1/agent/conversations/{id}/tasks` 的请求体 `AgentCreateTask` **已经支持 `contextCaptureIds: string[]`**（UUID 数组，当前上限 `5`，与 `contextDocumentIds` 去重合计最多 `5` 个）。
- 后端 `KnowledgeMaterials.java` 已原生支持按 `capture:<id>` 读取并冻结卡片正文、备注与来源为任务材料（`MaterialCardKind.CAPTURE`）。
- 因此，**1–5 张卡片的批量 Agent 整理无需新增后端任务接口**，可直接复用现有任务受理、SSE 追踪、工作区预览与审批写入全链路。

#### 5.1.2 前端交互设计
1. **入口（`capture-batch-bar.tsx`）**：
   - 在未归档、非回收站态的底部批量条中，新增 `用 Agent 整理` 按钮（`Sparkles` 图标，置于“合并成新文章”旁）。
   - 勾选数量在 `1..5` 时可用；勾选数量 `> 5` 时禁用按钮并通过 Tooltip 说明“Agent 单次最多附带 5 张卡片，请精简选择后整理”（未来如扩大预算再统一调整 `AgentCreateTask` 上限，避免超出模型上下文预算）。
2. **多卡 Agent 面板（`capture-workbench.tsx` + `agent-panel.tsx` + `agent-conversation.tsx`）**：
   - 扩展 `ContextAgentSidebar` / `AgentPanel` 支持 `captures?: Array<{ id: string; title: string; revision: number }>`（向下兼容单卡 `capture`）。
   - 多卡模式下：
     - 打开右侧 Agent 侧栏并创建/切换到独立的新会话（不覆盖某张单卡原有的 `capture:<id>` 专用会话）；
     - 在输入框上方以紧凑芯片列出已附带的 N 张卡片（支持移除某张，移除至 0 张时退化为普通会话）；
     - 提供 2–3 个可直接点击的整理起手式（例如：`综合这几张卡片，提炼要点并起草一篇新文章`、`帮我梳理这些碎片的共同主题，并建议关联到哪些已有页面`）；
     - 发送任务时将当前附带的 `captures.map(c => c.id)` 填入 `AgentCreateTask.contextCaptureIds`，同时保留用户模型选择。
   - 审批写入生成正式文章后，沿用现有回执机制刷新文档树与卡片列表。

### 5.2 详情页“可能相关页面”一键关联

#### 5.2.1 后端只读推荐接口
新增 `GET /api/v1/captures/{id}/related-documents`（query `limit`，范围 `1..5`，默认 `3`）：

- **模块边界**：`capture` 模块仅依赖公开接口 `KnowledgeSearchApi`（不读取 `knowledge` 内部表），确保严格模块化隔离。
- **确定性召回策略（零 LLM 调用，低延迟）**：
  1. 校验卡片归属与状态（非本人或不存在返回 404；已回收卡片返回空数组）。
  2. 提取最多 `3` 组去重查询词（按信息密度排序）：
     - 优先级 1：卡片自身的 `tags`（最多取前 2 个，直接通过 `KnowledgeSearchApi.Query(tag=...)` 精准匹配同标签文章，也用 `q` 匹配文章标题）；
     - 优先级 2：`userTitle` 或 `previewTitle` 提取的显著词组（去除停用词与纯符号，截取 2–30 码点）；
     - 优先级 3：`sourceHostname` 去掉 `www.` 后的主干名（仅当非泛站点如 `mp.weixin.qq.com` / `zhihu.com` / `github.com` 时作为弱信号）或 `rawText` 首行关键词。
  3. 对每组查询词调用 `KnowledgeSearchApi.search(ownerId, ...)`（单次 `limit=5`），合并结果并：
     - 过滤掉已在 `capture_document_links` 中的页面；
     - 累加命中的 `score`（`title`=3、`tag`=2、`body`=1）与命中轮次，按综合分倒序、文档 `updatedAt` 倒序截断取前 `limit` 条。
- **响应格式**（统一 `{ code, desc, data }`）：
  ```json
  {
    "items": [
      {
        "documentId": "uuid",
        "title": "PostgreSQL 索引与锁机制笔记",
        "matchedBy": "tag",
        "reason": "匹配标签 #postgresql"
      }
    ]
  }
  ```
- **降级原则**：无显著关键词或无命中时返回空数组 `[]`；该查询失败不影响卡片详情展示。

#### 5.2.2 前端交互（`capture-detail.tsx`）
- 仅在卡片未回收、未归档且处于阅读态时异步请求 `GET /api/v1/captures/{id}/related-documents`（React Query 缓存，key 绑定 `capture.id + capture.revision`）。
- 在“关联页面”区块下方渲染一行低调的建议芯片：`可能相关：` + `+ 页面标题`（虚线边框 `border-dashed border-kb-control`，Tooltip 展示 `reason`）。
- 点击 `+ 页面标题` 直接调用现有 `PUT /api/v1/captures/{id}/document-links`，将新 `documentId` 与当前已有 `linkedDocuments` 合并提交（带 `baseRevision` CAS）；成功后自动刷新卡片，卡片状态按既有规则转为 `organized`。

### 5.3 重复链接轻提示

- **后端**：在 `GET /api/v1/captures/{id}` 的详情响应中（或复用同源查询），当卡片存在 `sourceUrl` 且同账号下存在其他未回收、相同 `source_url` 的卡片时，返回轻量只读字段 `duplicateCount: integer`（不含自身，列表接口不强制计算或仅详情返回，避免额外开销）以及 `GET /api/v1/captures?sourceUrl=...` 或直接复查列表。
  - 更简实现：详情接口 `Capture` 新增可选只读字段 `relatedDuplicateIds?: string[]`（最多返回最近 5 张同 URL 未回收卡片 ID）或在 `GET /api/v1/captures/{id}/related-documents` 一并返回 `duplicateCaptures: [{ id, displayTitle, createdAt, organizationState }]`。推荐放在详情专属的 `related` 响应中，避免扩大高频 `Capture` 列表模型体积。
- **前端**：若存在同链接历史卡片，在详情 URL 下方显示一行克制的次级提示（如 `收集箱中还有 1 张相同链接的卡片 · 查看`），点击可切换到对应卡片或勾选合并，不阻止用户继续存同一链接。

---

## 6. 未来扩展预留：IM 转发入箱边界（本期不实施）

本次暂不选定具体 IM（Telegram / 飞书 / 企业微信），但在 Slice 1–3 设计中保持以下不破坏扩展性的边界：

1. **来源编码可扩展**：`CaptureSource` 沿用稳定小写字符串编码；未来接入时仅需通过增量迁移扩展 `captures_source_check`（例如增加 `im` 或按渠道细分）并在前端 `captureSourceNames` 增加文案。
2. **天然幂等防重复**：`POST /api/v1/captures` 的 `clientOperationId` 可由未来 IM 桥接器根据 `(platform, chatId, messageId)` 确定性生成 UUIDv5，直接抵御 Webhook 重试导致的重复卡片。
3. **统一一等创建契约**：Slice 2 将 `tags` 纳入 `CaptureCreateRequest` 后，未来 IM 桥接器只需把消息文本、转发链接、先传好的 `assetIds` 与提取出的 `tags` 组装为标准 `POST /api/v1/captures` 请求，无需修改任何核心收集领域逻辑。
4. **独立受限凭据原则**：未来 IM 接入应使用独立签发、可单独吊销、最小权限的个人设备/接入凭据，不复用 Web 浏览器主会话，也不引入无鉴权公网 Webhook 直写业务库。

---

## 7. 验证与交付矩阵

按仓库[测试与环境说明](../../testing-and-environments.md)分切片验收，确保每步独立可交付、可回滚：

| 切片 | 必跑验证 | 真实浏览器 / 集成证据 |
| --- | --- | --- |
| **Slice 1** | `apps/web` 受影响 Vitest 单元与组件测试（卡片形态渲染、时间分组、悬停快操、详情底部外露动作、归档后自动前进与撤销）+ TypeScript 类型检查 | 真实浏览器验证：卡片悬停快操、详情归档自动前进与撤销、宽屏并排 / 窄屏抽屉 / 手机布局及暗色主题 |
| **Slice 2** | 后端 `CaptureFlowTest`、`CaptureHttpTest`、`CaptureSearchFlowTest`、`MigrationBaselineContractTest`、`OpenApiContractTest`；运行 `backend:generate` 并核对类型差异；Web 粘贴/拖拽上传与标签筛选测试 | 专用 `TEST_DATABASE_URL` 运行 `CaptureIT`（验证 `V8__capture_tags.sql`、标签 CAS、大小写归一、幂等冲突与计数隔离）；真实浏览器验证粘贴截图与草稿刷新恢复 |
| **Slice 3** | 后端 `related-documents` 单元与集成测试（验证跨模块仅走 `KnowledgeSearchApi`、排除已关联与回收页、跨账号 404）；`OpenApiContractTest` + `backend:generate`；Web 批量条 Agent 入口与推荐一键关联测试 | 隔离全栈验证：批量勾选 2–3 张卡片发起 Agent 任务并确认审批成文；详情点击推荐芯片完成 CAS 关联并更新 `organizationState` |

---

## 8. 实施前待确认项（若有异议可调整）

1. **Slice 2 标签与知识库标签是否保持隔离**：本设计默认隔离（`capture_tags` 独立于 `knowledge_tags`），避免碎片临时标签污染正式文章和公开博客。
2. **Slice 3 批量 Agent 上限**：默认先沿用后端已有 `contextCaptureIds` 上限 `5` 张（零额外风险、改动最小）；如需首期放宽至 `10` 张，需同步调整 `AgentCreateTask` 契约与后端材料配额检查。
3. **实施顺序**：建议严格按 `Slice 1 → Slice 2 → Slice 3` 逐个落地、独立验证提交，先拿到最直观的日常体验提升。
