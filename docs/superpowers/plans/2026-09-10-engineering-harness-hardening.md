# 工程 Harness 加固规划

Goal: 让"改一行代码 → 知道对错"的回路变短，让已经写在文档里的约束出现在代码和门禁里。
Scope: 仓库级工具链、CI、代码意图层文档。不改产品行为、不改公开契约、不重写历史。

## 前提

这里的 "harness" 指工程护栏与反馈回路：静态检查、测试入口、CI 门禁、以及让"为什么"可被读到的那一层。

## 分级原则

上一版按"先后顺序"排了 0–4 步，这个轴线选错了。**真正决定值不值得做的是维护风险，不是顺序。**

判断一件事能不能做，只看一条：

> **它有没有官方模板？有就抄，没有就推迟。**

理由是两类东西的失败模式完全不同：

| | 写错了会怎样 | 发现成本 |
| --- | --- | --- |
| 声明式配置（抄模板） | 立刻报错，且报得很大声 | 几分钟 |
| 自定义脚本（自己写逻辑） | 静默跑偏，你以为验证过了 | 可能几周后 |

所以本规划改成 A / B / C 三级，**C 级暂缓**。

## 诊断

仓库的**纪律水平**其实很高，问题不在"没人守规矩"，而在"规矩没有被自动化，且理由沉在文档里"。

当前事实（2026-09-10 实测）：

| 维度 | 现状 |
| --- | --- |
| 代码规模 | 592 个 TS/TSX 源文件，约 61k 行 |
| 测试 | 247 个测试文件、约 303 个用例 |
| 类型严格度 | `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `verbatimModuleSyntax` |
| 类型逃逸 | `any` 0 处、`@ts-ignore` 0 处、`as unknown as` 5 处 |
| 代码坏味道 | src 内 `console.log` 0 处、TODO/FIXME 0 处 |
| 源码注释 | 约 112 行（含测试辅助），src 占比极低 |
| Lint / 格式 | ESLint、Prettier、Biome、`.editorconfig` 全部缺失 |
| CI | 仅 `deploy-production.yml`，触发条件为 push main |
| Git hook | 仅 `commit-msg`（校验提交信息格式） |

结论：类型和测试这两层已经很厚，缺的是**中间那层自动约束**和**上面那层门禁**。这四个缺口的具体证据见下。

## 四个缺口与实测证据

### 缺口 1：反馈回路太长

已知 vitest 冷启动约 8 分钟（见 `.workbuddy/memory/2026-09-10.md`）。本次实测复现了同一形状：

| 实验 | 结果 |
| --- | --- |
| `@dontskb/editor` 全量单测（18 文件 / 172 用例） | 120.34s，**import 占 97%**、transform 2%、worker 1%；退出码 **1** |
| 同上，只跑 `safe-link.test.ts` 单文件（12 用例） | 45.40s，**environment 占 78%**、import 20%；用例本身只花 17ms |

两点值得注意：

1. **耗时几乎全在"准备"而不在"测试"**。纯逻辑单文件也要 45s，其中用例执行 17ms。
2. **全量运行退出了 1**，报 8 个 `Failed to start forks worker` / `Timeout waiting for worker to respond`，但 172 个用例全部通过。这一轮 `test` 命令对外是**失败**的——若 CI 在同样条件下执行 `verify`，会在"测试全绿"的情况下因基础设施报错而红。

补充事实：**只有 `apps/api` 有 `vitest.config.ts`**，其余五个包（`web`、`editor`、`sdk`、`shared`、`api-client`）全部跑在 vitest 默认配置上。

数据来自受资源限制的沙箱环境（进程实际 CPU 时间远低于墙钟时间，例如 editor 包 lint 实测墙钟 24s 而用户态 CPU 仅 1.38s），**绝对值不可信，需要在你本机复测**；但耗时分部与退出码异常是真实信号。

### 缺口 2：门禁在合并之后，不在之前

- `.github/workflows/` 只有 `deploy-production.yml`，没有 `pull_request` 触发的工作流。
- `.githooks/` 只有 `commit-msg`，校验的是提交信息格式，不是代码。

结论：门禁没有前移，反馈延迟 = 一次 PR 往返 + 一次主干提交。

### 缺口 3：静态约束整层缺失

TypeScript 只能管类型，管不了架构边界。`AGENTS.md` 规定领域层不得引入 NestJS / Drizzle / HTTP / 环境变量，**没有任何机器检查**。

但实测表明这一层的**补齐成本远低于预期**，见 B 级。

### 缺口 4：代码里只有 what，没有 why

不应当"全仓库补注释"——代码本身自文档化程度很高（类型驱动、命名清晰、领域层用 `RevisionConflictError` 这类错误表达不变量）。真正的缺口是**类型读不出来的约束**：

- 为什么必须"先持久化本地草稿，再提交服务器"
- 为什么"无法识别的未来版本草稿必须原样保留，不得以空内容覆盖"
- 为什么 `baseRevision` 冲突不能静默覆盖
- 为什么跨标签页刷新必须走 Web Locks
- 为什么正文投影必须由唯一持久化边界从最终 snapshot 生成

这些规则**已经写在 `AGENTS.md` 和专题文档里**，但代码侧没有任何指针。新来的人在 `save-controller.ts` 里看到 `writeTail` / `draftProtected` / `saveLoop` 三个字段时不知道它们为什么存在。

缺的不是文档，是**文档与代码之间的双向链接**。

## A 级 · 纯文字，零运行风险 — 现在做

对应原第 3、4 步。不引入任何新工具、新脚本、新依赖，改动全部是 Markdown，失败模式最差也只是"话没写清楚"。

- [ ] **不变量摘要**：只给承载核心约束的文件加 3–6 行文件头块注释，回答"这里管什么、为什么这么排、破坏它会怎样"。首批候选：
  - `apps/api/src/modules/knowledge/domain/document.ts`（修订冲突语义）
  - `apps/web/src/features/documents/save-controller.ts`（写入串行、草稿保护）
  - `apps/web/src/features/documents/use-document-editing-session.ts`（会话所有权）
  - `apps/web/src/features/auth/authenticated-fetch.ts`（凭据边界）
  - `apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.ts`（投影与事务）
  - 内容投影边界、资产授权、agent 的 policy / tools、草稿存储、历史版本服务
  - 每个文件头末尾写清对应文档路径，形成代码 ↔ 文档双向链接。
- [ ] **能用断言表达的不写注释**：可写成 `assert` 或领域错误的不变量一律用代码表达，向 `RevisionConflictError` 对齐。
- [ ] **建立 `docs/adr/`**：把散落在 13 份 spec 与 20 份 report 里的关键决策抽成一页一条（背景 / 决定 / 代价 / 被否方案）。首批：访问 JWT 而非 Cookie、blockId 稳定、草稿先本地后服务端、R2 直传预签名、正文投影单边界、agent 提案需确认。
- [ ] **拆分 118 行的根 `AGENTS.md`**：根文件保留"路由 + 全局禁令"，局部约定下沉到目录级 `AGENTS.md` 或 `docs/` 专题。
- [ ] **补一张变更影响地图**：改 X → 必须同时改哪些文档、跑哪些验证。现有测试表格是雏形，缺"文档联动"这一列。

验收：打开 `save-controller.ts` 前 10 行，能知道保存顺序约束，并知道去哪读完整规则。

## B 级 · 抄官方模板的声明式配置 — 成本已实测，可选

对应原第 1 步的**窄化版**。原方案把它写得像是要"引入 lint 并清理存量"，听起来很贵。实测下来不是。

### 实测数据

用 `typescript-eslint` 官方推荐集（**非类型感知**）对全部 308 个 src 文件跑一遍：

| 指标 | 结果 |
| --- | --- |
| 扫描文件 | 308 个 |
| 零问题文件 | 293 个 |
| 有问题的文件 | 15 个 |
| 告警总数 | 32 个，规则只有两条：`no-unused-vars` 31、`prefer-const` 1 |
| `no-console` 告警 | **0 个**（src 本来就干净） |

把 32 个告警拆开看，成本真相是：

- **26 个是 `_` 前缀的刻意忽略**（`_session`、`_owner`、`_guard`、`_`…）。这是解构时有意丢弃字段的通行写法，作者本来就在做对的事。配上官方的 `^_` 忽略模式即全部消失，**不需要改代码**。
- **真正要处理的只有 6 处**：5 个没用上的导入（`CompiledDocument`、`ApiPropertyOptional`、`EditorDocument`、`SlashItemId`、`response`）+ 1 个 `prefer-const`。

也就是说：**一个配置文件 + 6 处修改**，这就是这一级的全部成本。

下面这段配置**已经实际跑过并验证**：加上 `^_` 忽略模式后，308 个文件里 302 个零问题，剩余 error 恰好 6 个（就是上面列的 6 处，无新增遗漏）。

### 建议做的事

- [ ] 加一个 `eslint.config.mjs`（根级一个文件），内容用官方推荐集，并开启 `^_` 忽略模式：

```js
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/*.d.ts'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
      }],
    },
  },
);
```

- [ ] 清掉那 6 处真实告警。
- [ ] 加 `.editorconfig`（行尾、缩进、字符集），一个文件，消除跨编辑器噪声。
- [ ] **只加架构边界规则，不加类型感知规则**：
  - `apps/api/src/modules/*/domain/**` 禁止 import `@nestjs/*`、`drizzle-orm`、`@dontskb/api-client`、HTTP 与环境变量模块
  - `packages/*/src/**` 禁止 import `apps/**` 内部路径

### 明确不上：类型感知规则

试过 `no-floating-promises` / `no-misused-promises`（需要 `projectService`），**跑了 12 分钟没跑完就手动终止**，而且此前用文本方式粗查并没有发现浮空 Promise 的迹象。收益低、成本高，**不上**。

如果哪天要上，前提是先在正常机器上量出冷启动耗时，再决定值不值。

验收：故意在领域层 import 一个 NestJS 模块，lint 报错。

## 格式化工具：实测与决策（待定）

### 问题

代码普遍紧凑：一行多条语句、对象字面量不换行、JSX 子元素挤在一行。

| 指标 | 值 |
| --- | --- |
| 有效代码行（src，不含测试） | 26,007 |
| 平均行长 | 53 |
| 中位数 / P75 / P90 / P95 | 41 / 70 / 104 / 136 |
| >80 / >100 / >120 / >140 字符占比 | 18.9% / 10.9% / 6.8% / 4.5% |

密集**不是均匀分布**的。超过 120 字符的行数最多的文件：`agent-service.ts` 77、`settings-page.tsx` 66、`agent-panel.tsx` 65、`drizzle-agent-store.ts` 62、`agent-tools.ts` 59。集中在 **agent 模块**——也就是最近在活跃开发、且工作树里仍有未提交改动的部分。风格漂移是近期的。

### 关键实测：blast radius

用 Prettier 3.9.6 与 Biome 2 在只读模式下对 310 个 src 文件做检查（未写入任何文件）：

| 配置 | 需要改动的文件数 |
| --- | --- |
| Prettier 默认（双引号 + 箭头强制括号），80 / 100 / 120 宽 | 310 / 310 / 310 |
| Prettier 贴合现有风格（单引号 + 省略箭头括号），80 宽 | 293 |
| 同上，100 宽 | 281 |
| 同上，120 宽 | 266 |

两个结论：

1. **行宽不是变量。** 默认配置下三种宽度全部命中 310 个文件——差异来自引号风格、箭头括号这类默认值，不是行长。
2. **即便调到贴合现有风格 + 120 宽，仍有 266 / 310（约 86%）需要改动。**

单文件样本 `apps/web/src/features/settings/settings-page.tsx`：

| 版本 | 行数 |
| --- | --- |
| 原始 | 169 |
| Prettier（120 宽） | 689 |
| Biome（120 宽） | 693 |

两个工具的输出几乎一致。**差异不在输出质量，在工具形态。**

### 工具选择：Biome

理由不是排版质量，是**工具数量**：

- 上面 B 级建议引入 ESLint。**ESLint + Prettier 是两套工具**，需要 `eslint-config-prettier` 调和冲突规则——这正是本文档之前写"不并行两套格式工具"要避免的情况。
- **Biome 一个工具同时做 format 与 lint**，Rust 实现。对本仓库尤其有意义：反馈回路已经很长，再叠一层 Node 工具只会更慢。
- Biome 的 `noRestrictedImports` 足以表达 B 级要的架构边界，`noUnusedVariables` / `noUnusedImports` 覆盖 lint 部分。
- 实测中 Biome 的 `--quote-properties=preserve` 保留了中文对象键的引号（`'模型连接':`），Prettier 会去掉。对本仓库的中文键更安全。

结论：**如果做格式化，用 Biome，并把 B 级的 ESLint 一并替掉**——一个工具，一份配置。

### 实施顺序（若决定做）

1. 先加 `.editorconfig`（零风险，先落）。
2. 加 `biome.json`，`lineWidth` 取 120（更接近现状，改动面更小）。
3. **一次性全量格式化后，立刻建 `.git-blame-ignore-revs` 并把该提交写进去。** 本仓库重视历史可追溯，一次改 300 个文件会毁掉 `git blame`；不做这一步就不要做格式化。
4. 之后 formatter 只在编辑器保存时跑，不接进提交钩子（避免 C 级那类维护税）。

### 需要先回答的问题

格式化工具解决的是**排版一致性**，不是**阅读密度**：

- 目标是"防止风格继续漂移" → 值得做，一次性成本已量化。
- 目标是"让代码不那么挤、更好读" → 只能解决一半。Prettier 与 Biome 都**无法折行超长字符串字面量**——`settings-page.tsx` 里那些 300–700 字符的 className 属性行，格式化后仍然是长行。要真正解决得改写法（抽 className 常量、拆小组件），那是另一件事。

这两条要分开决策，不要混在一起。

## C 级 · 需要自己写逻辑或持续维护 — 暂缓

这一级包含原第 2 步（PR 门禁、git hooks）和原第 0 步里的测试入口拆分。**暂缓的理由是充分的，不是妥协：**

- **git hooks 是纯维护税**：`pre-commit` / `pre-push` 每次提交都要跑，一旦慢了或者写错了，最可能的结局就是被 `--no-verify` 绕过，或者被人直接删掉——护栏变成摆设，还赔上一次信任。
- **`test:fast` / `test:full` 拆分需要自己写筛选逻辑**，正是上表里"写错了会静默跑偏"的那一类：如果筛选漏了文件，你会以为测过了，其实没测。
- **PR 门禁依赖测试回路有可信基线**。而现在全量运行会以退出码 1 结束，此时加门禁等于加一个随机变红的红绿灯。

### 什么条件下重新考虑

不是"以后有空再说"，而是有明确的触发条件：

1. **测试回路先有可信基线**：在你本机复测，单文件与全量的耗时都要能接受，且全量退出码稳定为 0。
2. **你确实开始跳过验证**：如果出现"因为太慢所以不跑测试，直接提交"的情况，说明这一级开始有真实收益，值得投入。
3. **在此之前，只做一件零脚本的事**：给缺 `vitest.config.ts` 的五个包补上配置文件，显式声明 `environment`（纯逻辑包用 `node`，需要 DOM 的组件测试用 `jsdom`）。这是声明式配置，不是脚本。注意实测中 environment 占了纯逻辑测试 78% 的时间，但**先在正常机器确认这个占比是否成立**再动手。

## 上一版规划的两处错误

一并记下，避免下次再犯：

1. **排序错误**：原方案写"第 0 步必须先做，否则后面门禁都会被绕过"。这个依赖关系只对第 2 步（门禁）成立。**Lint 是秒级的，与测试快慢无关**——把最便宜的静态层排在最贵的测试提速之后，是错的。
2. **成本误判**：原方案把静态层描述成一项需要长期投入的工作。实测是"一个配置文件 + 6 处修改"。**凭感觉估成本，和实测之间差了不止一个数量级。**

## 明确不做

- 不为了"有注释"而补注释；自文档化的代码保持原样。
- 不引入类型感知 lint（成本实测过高）。
- 不引入双套格式工具：ESLint 与 Prettier 不并行。若做格式化，改用 Biome 单工具同时承担 format 与 lint。
- 不在没有 `.git-blame-ignore-revs` 的情况下做全量格式化。
- 不写自定义检查脚本。
- 不重写已有英文提交历史，不动 `0000_init.sql` 基线。
- 不为通过新门禁而放宽现有 TypeScript 配置或删减测试。

## Verification

本规划为纯文档产出。A、B 两级的验收条件已在对应小节给出，C 级的复现条件也已写明。

2026-09-10 已完成的实测（在隔离环境临时安装 `eslint@9.39.5` + `typescript-eslint@8.70.0`，未向本仓库写入任何依赖或配置）：

| 验证项 | 结果 |
| --- | --- |
| 官方推荐集（非类型感知）扫全部 src | 308 文件，32 error，规则仅 `no-unused-vars` × 31、`prefer-const` × 1 |
| 上述告警构成 | 26 个 `_` 前缀刻意忽略 + 5 个未使用导入 + 1 个 `prefer-const` |
| `no-console` 告警 | 0 |
| 加入 `^_` 忽略模式后重跑（即 B 级方案原文） | 302 文件零问题，**剩余 error 恰好 6**，与预估一致 |
| 类型感知规则（`projectService` + `no-floating-promises`） | 跑 12 分钟未完成，手动终止，判定为不可用 |

限制说明：所有耗时数据来自受资源限制的沙箱环境，进程用户态 CPU 远低于墙钟时间（editor 包 lint 墙钟 24s / CPU 1.38s），**绝对耗时需在你本机复测**；告警数量与规则分布不受此影响，可直接采信。

执行 A、B 级后在此追加实际结果。
