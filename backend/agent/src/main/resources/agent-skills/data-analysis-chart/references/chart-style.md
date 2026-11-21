# 中文图表视觉规范

在沙箱中使用 `matplotlib` / `seaborn` 绘制中文图表时遵循以下约定，确保图像清晰、耐看且无乱码。

## 1. 中文字体与基础参数

优先按环境已安装字体顺序回退，并显式关闭负号乱码：

```python
import matplotlib.pyplot as plt
from matplotlib import font_manager

candidates = [
    "Noto Sans CJK SC",
    "Noto Sans SC",
    "Source Han Sans SC",
    "WenQuanYi Micro Hei",
    "SimHei",
    "PingFang SC",
    "DejaVu Sans",
]
available = {f.name for f in font_manager.fontManager.ttflist}
chosen = [name for name in candidates if name in available]
if chosen:
    plt.rcParams["font.sans-serif"] = chosen + ["DejaVu Sans"]
plt.rcParams["axes.unicode_minus"] = False
plt.rcParams["figure.dpi"] = 180
plt.rcParams["savefig.dpi"] = 200
```

## 2. 配色与留白

- **背景与边框**：使用纯白画布 `#FFFFFF`，去除顶部和右侧边框（`ax.spines['top'].set_visible(False)`、`ax.spines['right'].set_visible(False)`），其余坐标轴使用柔和灰 `#CBD5E1`。
- **网格线**：仅开启主值轴轻网格（`alpha=0.35`, `linestyle='--'`, `color='#94A3B8'`），避免满屏深色网格。
- **克制色板**：优先使用低饱和高对比色系，如 `#2F6F5E`（主青绿）、`#3B82F6`（钢蓝）、`#D97706`（琥珀）、`#DC2626`（警示红）、`#64748B`（中性灰）。强调项用主色，其余对比项用柔和灰或低饱和色。

## 3. 信息层级与可读性

- **标题与副标题**：主标题直接写核心结论（如「2026 Q3 环比增长 18.4%，华东区贡献最大增量」），副标题补充时间范围与单位。
- **数值标注**：柱状图与关键拐点直接标注格式化数值（如 `12.4 万`、`+8.2%`），减少读者来回对照纵轴的成本。
- **防重叠检查**：长分类名优先使用水平条形图（`barh`）或适度旋转刻度；保存前使用 `bbox_inches="tight", pad_inches=0.25` 防止文字被裁切。
- **保存后必检**：输出到 `outputs/*.png` 后务必用 `inspect_sandbox_image` 复核无乱码、无重叠、无裁切。
