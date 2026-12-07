---
name: interactive-visual
description: 制作交互式聊天微件（dontskb-widget）、可视化图解、原生图表与仪表盘时的分层选型、安全沙箱约束与主题变量规范。
---

# 交互视觉与图解制作规范

当用户希望通过图表、交互演示、参数模拟器、公式计算器、步骤可视化或仪表盘来理解复杂概念或数据时，按以下三层选型与强约束执行。

## 1. 三层视觉选型（先选最轻的）

1. **80% 静态与结构化表达 → 原生内联块**
   - 直接在聊天回复或文章中输出 `dontskb-chart`、`dontskb-metrics`、`dontskb-timeline`、`dontskb-tabs`、`dontskb-mindmap`、`mermaid` 或 `> [!NOTE|TIP|WARNING]`。
   - 渲染秒出、风格与宿主完全一致，且可原样存入知识库文章。能用原生块清晰表达时，不要退回手写 HTML。
2. **15% 轻量交互微件 → 聊天内联 `dontskb-widget`**
   - 适用于参数滑块、交互模拟器、公式计算器、状态/步骤演示、可点击的自定义 SVG 图解等原生块无法表达的轻量交互。
   - 直接在聊天回复中输出 ```` ```dontskb-widget ```` 自包含 HTML+CSS+JS 代码块，前端会在安全沙箱内无缝内联渲染并自动测高。
3. **5% 复杂多面板仪表盘或完整小应用 → 沙箱 `outputs/*.html`**
   - 总高度超过 `450px`，或包含多 Tab、筛选、表格联动与大量数据时，在沙箱写入 `outputs/<name>.html` 并调用 `publish_output` 交付，在右侧工作区全屏展示（需要嵌入文章或视觉自检时配合 `render_diagram`）。

## 2. `dontskb-widget` 强约束

- **严禁任何外部网络依赖**：沙箱严格禁用外部网络请求。禁止 `<script src="https://...">`、`<link rel="stylesheet" href="...">`、Google Fonts、CDN 或远程图片；全部样式、SVG 图形与 JS 逻辑必须内联自包含，确保 Web、macOS 与 Android 离线秒开。
- **语义主题变量（自动适配浅色 / 深色）**：禁止写死纯白 `#fff` 或纯黑 `#000` 背景，统一使用宿主注入的 CSS 变量（附安全回退值）：
  - 表面与边框：`--kb-bg`（透明或容器底色）、`--kb-surface`（卡片底色）、`--kb-border`（细边框）
  - 文字：`--kb-fg`（主文字）、`--kb-muted`（次级说明）
  - 语义强调：`--kb-accent`（主强调色）、`--kb-accent-fg`（强调色上的文字）、`--kb-success`、`--kb-warning`、`--kb-danger`
  - 字体：`--kb-font-sans`（正文）、`--kb-font-mono`（等宽数字/代码）
- **流式布局与高度预算**：
  - 顶层样式固定：`body { margin: 0; padding: 12px; background: transparent; color: var(--kb-fg); font-family: var(--kb-font-sans); }`。
  - **严禁**在顶层容器使用 `100vh`、`h-screen` 或 `height: 100%`（会导致 iframe 自动测高塌陷或撑爆），**严禁**嵌套固定高度滚动盒子。
  - 目标总高度控制在 `<= 420px`，多列布局使用 `grid-template-columns: repeat(auto-fit, minmax(140px, 1fr))` 以在 `360px` 窄屏自动单列折行；数字展示开启 `font-variant-numeric: tabular-nums`。
- **交互克制与可靠**：不依赖外部库，避免冗长动画；状态变化实时反映到数值与 SVG/柱条，所有交互有清晰默认值与可读标签。

## 3. 最小可运行模板

```dontskb-widget
<style>
  body { margin: 0; padding: 12px; background: transparent; color: var(--kb-fg); font: 13px/1.5 var(--kb-font-sans); }
  .card { background: var(--kb-surface); border: 1px solid var(--kb-border); border-radius: 10px; padding: 14px; }
  .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 10px; }
  .val { font: 600 18px/1 var(--kb-font-mono); color: var(--kb-accent); font-variant-numeric: tabular-nums; }
  input[type=range] { width: 100%; accent-color: var(--kb-accent); margin: 4px 0 12px; }
  .bars { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
  .track { height: 8px; background: var(--kb-border); border-radius: 99px; overflow: hidden; margin-top: 4px; }
  .fill { height: 100%; background: var(--kb-accent); transition: width .15s ease; }
  .muted { color: var(--kb-muted); font-size: 12px; }
</style>
<div class="card">
  <div class="row"><span>年化收益率 <strong id="rLbl">6%</strong> · 期限 10 年</span><span class="val" id="total">¥17,908</span></div>
  <input id="rate" type="range" min="1" max="15" step="0.5" value="6" aria-label="年化收益率">
  <div class="bars">
    <div><div class="muted">本金 ¥10,000</div><div class="track"><div class="fill" id="b1" style="width:56%"></div></div></div>
    <div><div class="muted">复利收益 <span id="gain">¥7,908</span></div><div class="track"><div class="fill" id="b2" style="width:44%;background:var(--kb-success)"></div></div></div>
  </div>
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
