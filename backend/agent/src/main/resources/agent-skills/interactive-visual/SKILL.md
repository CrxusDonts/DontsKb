---
name: interactive-visual
description: 制作交互式聊天微件（dontskb-widget）、可视化图解、原生图表与沙箱交互页（outputs/*.html）时的双层表达路由、无外框套壳排版、安全沙箱约束与主题变量规范。
---

# 交互视觉与图解制作规范

当用户希望通过图表、交互演示、参数模拟器、公式计算器、步骤可视化、大数据集时间线或仪表盘来理解复杂概念或数据时，按以下分层表达契约与强约束执行。

## 1. 分层表达选型（先选最轻，严禁超载内联）

1. **静态与精炼结构化表达 → 原生内联块**
   - 直接在聊天回复或文章中输出 `dontskb-chart`、`dontskb-metrics`、`dontskb-timeline`（**≤ 20 节点**）、`dontskb-tabs`、`dontskb-mindmap`、`mermaid` 或 `> [!NOTE|TIP|WARNING]`。
   - 图表、指标卡、时间线和标签页使用严格 JSON。图表最多 24 个数据项或分类，多系列图最多 6 个系列。指标卡最多 12 项，时间线最多 20 项，标签页最多 8 栏。能用原生块清楚表达时优先使用。
2. **Mode A：轻量单屏交互微件 → 聊天内联 `dontskb-widget`**
   - 适用于参数滑块、交互模拟器、公式计算器、状态/步骤演示、可点击的自定义 SVG 图解等原生块无法表达的单屏轻量交互。
   - 直接在聊天回复中输出 ```` ```dontskb-widget ```` 自包含 HTML+CSS+JS 代码块，前端会在安全沙箱内无缝内联渲染并自动测高。
   - 适用边界：总高度 **`<= 420px`**（硬上限 `450px`），单屏聚焦 1 个交互主题，不塞多面板或长表格。
3. **Mode B：大数据集 / 全量明细 / 复杂多面板交互页 → 沙箱脚本生成 `outputs/*.html`**
   - 何时必须走 Mode B：超过 `20` 条的逐条时间线/清单、全量明细对照、多 Tab/搜索/筛选/排序联动、总高度超过 `450px` 的仪表盘或完整交互图解页。
   - **严禁**在聊天正文中硬写超大 JSON 或超长内联 HTML（极易触及单次输出上限导致截断）。
   - 标准流程：在沙箱工作区用脚本（如 Python/Node）从已读材料整理数据并生成自包含单文件 `outputs/<name>.html` → 用 `execute` 验证结构与脚本无语法错误（需要视觉复核或嵌入文章时配合 `render_diagram` / `read_file` 截图自检）→ 调用 `publish_output` 交付 → 聊天正文只提供精炼摘要与产物入口。

## 2. Mode A（`dontskb-widget`）强约束

- **无外框套壳（Flush Rendering）**：宿主消息流已提供清晰视觉容器。**禁止**在微件最外层再套 `.card` 边框盒子、阴影卡片或重复大标题框；直接以透明底流式排布，仅在内部控件、数据格、滑块轨或状态标签上局部使用 `--kb-surface` 与 `--kb-border`。
- **严禁任何外部网络依赖**：沙箱严格禁用外部网络请求。禁止 `<script src="https://...">`、`<link rel="stylesheet" href="...">`、Google Fonts、CDN 或远程图片；全部样式、SVG 图形与 JS 逻辑必须内联自包含，确保 Web、macOS 与 Android 离线秒开。
- **语义主题变量（自动适配浅色 / 深色）**：禁止写死纯白 `#fff` 或纯黑 `#000` 背景，统一使用宿主注入的 CSS 变量（附安全回退值）：
  - 表面与边框：`--kb-bg`（透明或容器底色）、`--kb-surface`（局部数据格/控件底色）、`--kb-border`（细边框与分隔线）
  - 文字：`--kb-fg`（主文字）、`--kb-muted`（次级说明）
  - 语义强调：`--kb-accent`（主强调色）、`--kb-accent-fg`（强调色上的文字）、`--kb-success`、`--kb-warning`、`--kb-danger`
  - 字体：`--kb-font-sans`（正文）、`--kb-font-mono`（等宽数字/代码）
- **流式布局与高度预算**：
  - 顶层样式固定：`body { margin: 0; padding: 8px 4px; background: transparent; color: var(--kb-fg, #1f2328); font-family: var(--kb-font-sans, system-ui, sans-serif); }`。
  - **严禁**在顶层容器使用 `100vh`、`h-screen` 或 `height: 100%`（会导致 iframe 自动测高塌陷或撑爆），**严禁**嵌套固定高度滚动盒子。
  - 目标总高度控制在 `<= 420px`，多列布局使用 `grid-template-columns: repeat(auto-fit, minmax(140px, 1fr))` 以在 `360px` 窄屏自动单列折行；数字展示开启 `font-variant-numeric: tabular-nums`。
- **交互克制与可靠**：不依赖外部库，避免冗长动画；状态变化实时反映到数值与 SVG/柱条，所有交互有清晰默认值与可读标签。

## 3. Mode A 最小可运行模板（无外框套壳）

```dontskb-widget
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 8px 4px; background: transparent; color: var(--kb-fg, #1f2328); font: 13px/1.5 var(--kb-font-sans, system-ui, sans-serif); }
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 8px; }
  .val { font: 600 18px/1 var(--kb-font-mono, ui-monospace, monospace); color: var(--kb-accent, #2563eb); font-variant-numeric: tabular-nums; }
  input[type=range] { width: 100%; accent-color: var(--kb-accent, #2563eb); margin: 2px 0 12px; }
  .bars { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
  .cell { background: var(--kb-surface, rgba(127,127,127,.06)); border: 1px solid var(--kb-border, rgba(127,127,127,.2)); border-radius: 8px; padding: 10px 12px; }
  .track { height: 6px; background: var(--kb-border, rgba(127,127,127,.2)); border-radius: 99px; overflow: hidden; margin-top: 6px; }
  .fill { height: 100%; background: var(--kb-accent, #2563eb); transition: width .15s ease; }
  .muted { color: var(--kb-muted, #656d76); font-size: 12px; }
</style>
<div class="head"><span>年化收益率 <strong id="rLbl">6%</strong> · 期限 10 年</span><span class="val" id="total">¥17,908</span></div>
<input id="rate" type="range" min="1" max="15" step="0.5" value="6" aria-label="年化收益率">
<div class="bars">
  <div class="cell"><div class="muted">本金 ¥10,000</div><div class="track"><div class="fill" id="b1" style="width:56%"></div></div></div>
  <div class="cell"><div class="muted">复利收益 <span id="gain">¥7,908</span></div><div class="track"><div class="fill" id="b2" style="width:44%;background:var(--kb-success,#16a34a)"></div></div></div>
</div>
<script>
  const rate = document.getElementById('rate'), rLbl = document.getElementById('rLbl'),
        total = document.getElementById('total'), gain = document.getElementById('gain'),
        b1 = document.getElementById('b1'), b2 = document.getElementById('b2');
  const render = () => {
    const r = Number(rate.value), p = 10000, fv = Math.round(p * Math.pow(1 + r / 100, 10)), g = fv - p;
    rLbl.textContent = r + '%'; total.textContent = '¥' + fv.toLocaleString(); gain.textContent = '¥' + g.toLocaleString();
    b1.style.width = (p / fv * 100).toFixed(1) + '%'; b2.style.width = (g / fv * 100).toFixed(1) + '%';
  };
  rate.addEventListener('input', render); render();
</script>
```

## 4. Mode B（`outputs/*.html`）脚本生成规范

- 用脚本将数据数组与 HTML/CSS/JS 模板分离拼接，避免模型逐行手写大段重复 DOM。
- 单文件自包含，禁止任何外部 CDN/字体/图片依赖；通过 `@media (prefers-color-scheme: dark)` 与响应式网格兼顾浅深色及窄屏。
- 优先提供顶部关键指标概览 + 搜索/标签筛选/排序控件 + 清晰的明细时间线或表格视图；生成后写入 `outputs/<name>.html` 并调用 `publish_output` 交付。
