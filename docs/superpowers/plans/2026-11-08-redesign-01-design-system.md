# 重写子项目 1：设计系统 实施计划

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** 在 `packages/ui` 建立新的鼠尾草设计系统（token、明暗主题、shadcn/Radix 组件），并提供一个开发用组件画廊页，供后续子项目直接使用。

**Architecture:** 新组件放在 `packages/ui/src/kit/`，以 `@dontskb/ui/kit/<name>` 导出，与旧组件并存；旧组件在后续子项目中逐页替换，最终在子项目 7 删除。新 token 用 `--kb-*` CSS 变量和 `kb-` 前缀的 Tailwind 名称，避免与旧的 `muted`、`accent`、`secondary` 等名称冲突（旧代码有 377 处 `*-muted`，语义与 shadcn 不同）。旧 token 的值改为引用新 token，使旧界面在被替换前先换成鼠尾草配色。

**Tech Stack:** React 19.2.8、Tailwind v4、shadcn/ui 组件源码（Radix：`radix-ui` 统一包）、`class-variance-authority`、`clsx`、`tailwind-merge`、`lucide-react`、`cmdk`、`sonner`、`motion`（已有 14.0.0）；测试用 Vitest 5 + Testing Library + user-event（`apps/web` 的 `components` 项目，jsdom）与 Playwright 1.62.1。

## Global Constraints

- 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 第 3 节；视觉基准：[design-system.html](../../redesign/mockups/design-system.html)。两者冲突时以规格为准。
- 依赖版本精确锁定（与仓库现有风格一致，不用 `^`）；使用 `corepack pnpm`，Node ≥22.22。
- 不新增路径别名；shadcn 生成代码中的 `@/lib/utils` 等导入一律改为相对导入。
- 所有新颜色、圆角、阴影、时长只能来自 `--kb-*` 变量，组件里不写裸色值。
- 新 Tailwind 名称一律带 `kb-` 前缀；不得修改或删除旧的 `@theme` 名称（`primary`、`muted`、`accent`、`secondary`、`surface` 等）。
- 不启用 Tailwind Preflight（旧编辑器样式依赖浏览器默认值）。
- 状态色必须与文字同时使用；交互控件在 `pointer: coarse` 下最小 44px。
- 遵守 `prefers-reduced-motion`、`prefers-reduced-transparency`、`forced-colors`。
- 不改 Java 后端、`packages/api-client` 生成文件、`packages/editor`、`apps/blog`；不改 `.env`。
- 界面文案为中文；代码注释简短，只说明不显然的原因。

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `packages/ui/src/kit/theme.css` | `--kb-*` 变量（浅色 `:root`、暗色 `[data-theme="dark"]`）、`@theme inline` 映射、`bg-kb-shell` / `kb-glass` 工具类、表单元素字体继承 |
| `packages/ui/src/kit/cn.ts` | `cn()`：clsx + tailwind-merge |
| `packages/ui/src/kit/motion.ts` | 浮层与面板的 motion 预设，读取减少动态效果设置 |
| `packages/ui/src/kit/button.tsx` | Button、IconButton |
| `packages/ui/src/kit/input.tsx`、`textarea.tsx` | 文本输入 |
| `packages/ui/src/kit/checkbox.tsx`、`switch.tsx` | 勾选与开关 |
| `packages/ui/src/kit/badge.tsx`、`kbd.tsx` | 标签与快捷键提示 |
| `packages/ui/src/kit/segmented.tsx` | 分段选择（Radix ToggleGroup 单选） |
| `packages/ui/src/kit/select.tsx` | 下拉选择（Radix Select） |
| `packages/ui/src/kit/dropdown-menu.tsx`、`context-menu.tsx` | 菜单 |
| `packages/ui/src/kit/popover.tsx`、`tooltip.tsx` | 弹出层与提示 |
| `packages/ui/src/kit/dialog.tsx`、`sheet.tsx` | 对话框与侧边抽屉 |
| `packages/ui/src/kit/toaster.tsx` | sonner 提示条与 `toast()` 再导出 |
| `packages/ui/src/kit/tabs.tsx` | 标签页 |
| `packages/ui/src/kit/command.tsx` | 命令面板原语（cmdk）与 CommandDialog |
| `packages/ui/src/tokens.css` | 只改值：旧变量改为引用 `--kb-*`（桥接） |
| `packages/ui/src/tailwind.css` | 增加 `@import "./kit/theme.css";` |
| `packages/ui/package.json` | 增加 `"./kit/*"` 导出与依赖 |
| `apps/web/src/features/dev/design-system-page.tsx` | 组件画廊（仅开发环境） |
| `apps/web/src/app/app.tsx` | 在 `import.meta.env.DEV` 时注册 `/dev/design-system` |
| `apps/web/tests/unit/kit/*.test.tsx` | 组件单测 |
| `apps/web/tests/e2e/redesign/design-system.spec.ts` | 画廊截图与暗色/减少动效检查 |
| `docs/design/design-system.md` | 新设计系统说明（token 表、组件清单、用法规则） |

---

### Task 1：依赖、token、主题与旧 token 桥接

**Files:**
- Modify: `packages/ui/package.json`
- Create: `packages/ui/src/kit/theme.css`、`packages/ui/src/kit/cn.ts`
- Modify: `packages/ui/src/tailwind.css`（第 1–6 行附近加一行 import）
- Modify: `packages/ui/src/tokens.css`（只改下表列出的变量的值，浅色与 `[data-theme="dark"]` 两处）
- Test: `apps/web/tests/unit/kit/theme.test.ts`

**Interfaces:**
- Produces: CSS 变量 `--kb-*`（见下）；Tailwind 颜色 `kb-shell-from`、`kb-shell-to`、`kb-surface`、`kb-subtle`、`kb-fg`、`kb-fg-muted`、`kb-fg-faint`、`kb-primary`、`kb-primary-hover`、`kb-on-primary`、`kb-tint`、`kb-tint-fg`、`kb-line`、`kb-control`、`kb-ring`、`kb-overlay`、`kb-danger`、`kb-danger-tint`、`kb-warning`、`kb-warning-tint`、`kb-success`、`kb-success-tint`；圆角 `rounded-kb-control`（10px）、`rounded-kb-card`（14px）、`rounded-kb-surface`（12px）；阴影 `shadow-kb-surface`、`shadow-kb-card`、`shadow-kb-overlay`；工具类 `bg-kb-shell`、`kb-glass`；函数 `cn(...inputs: ClassValue[]): string`（`packages/ui/src/kit/cn.ts`）。

- [ ] **Step 1：安装依赖（在仓库根目录）**

```bash
corepack pnpm --filter @dontskb/ui add --save-exact radix-ui class-variance-authority clsx lucide-react cmdk sonner
corepack pnpm --filter @dontskb/web add --save-exact lucide-react
```

然后在 `packages/ui/package.json` 的 `exports` 末尾加入：

```json
"./kit/*.css": "./src/kit/*.css",
"./kit/*": "./src/kit/*.tsx"
```

`cn.ts` 是 `.ts`，额外加一条精确导出：`"./kit/cn": "./src/kit/cn.ts"`，放在 `"./kit/*"` 之前。

- [ ] **Step 2：写失败的测试 `apps/web/tests/unit/kit/theme.test.ts`**

```ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cn } from '@dontskb/ui/kit/cn';

const theme = readFileSync(fileURLToPath(new URL('../../../../../packages/ui/src/kit/theme.css', import.meta.url)), 'utf8');
const legacy = readFileSync(fileURLToPath(new URL('../../../../../packages/ui/src/tokens.css', import.meta.url)), 'utf8');

const tokens = [
  'shell-from', 'shell-to', 'surface', 'subtle', 'fg', 'fg-muted', 'fg-faint', 'primary', 'primary-hover',
  'on-primary', 'tint', 'tint-fg', 'line', 'control', 'ring', 'overlay', 'danger', 'danger-tint', 'warning',
  'warning-tint', 'success', 'success-tint',
];

function block(css: string, selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('kit theme', () => {
  it('defines every token for light and dark', () => {
    for (const selector of [':root', '[data-theme="dark"]']) {
      const body = block(theme, selector);
      for (const name of tokens) expect(body, `${selector} --kb-${name}`).toContain(`--kb-${name}:`);
    }
  });

  it('uses the confirmed sage values', () => {
    const light = block(theme, ':root');
    expect(light).toContain('--kb-primary: #3f7a5e');
    expect(light).toContain('--kb-shell-from: #dde8e1');
    expect(block(theme, '[data-theme="dark"]')).toContain('--kb-primary: #7cc4a0');
  });

  it('maps every token into the kb- Tailwind namespace', () => {
    for (const name of tokens) expect(theme).toContain(`--color-kb-${name}: var(--kb-${name})`);
  });

  it('bridges legacy accent and text tokens to the kit', () => {
    expect(legacy).toMatch(/--accent:\s*var\(--kb-primary\)/);
    expect(legacy).toMatch(/--text-primary:\s*var\(--kb-fg\)/);
  });

  it('merges conflicting Tailwind classes', () => {
    expect(cn('px-2 text-kb-fg', false && 'hidden', 'px-4')).toBe('text-kb-fg px-4');
  });
});
```

- [ ] **Step 3：运行，确认失败**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit/theme.test.ts`
Expected: FAIL（`theme.css` 不存在 / `cn` 无法解析）。

注意：该测试是 `.ts`，会落在 `logic`（node）项目，可以读文件，正确。

- [ ] **Step 4：创建 `packages/ui/src/kit/cn.ts`**

```ts
import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// kb- 颜色与圆角是自定义名，需要告诉 tailwind-merge 它们与默认工具类同组。
const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: [{ kb: [(value: string) => value.length > 0] }],
      radius: [{ kb: ['control', 'card', 'surface'] }],
      shadow: [{ kb: ['surface', 'card', 'overlay'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
```

如果 `tailwind-merge` 当前版本的 `extendTailwindMerge` 主题键名不同，按其类型定义调整，保证 Step 2 的 `cn` 断言通过即可。

- [ ] **Step 5：创建 `packages/ui/src/kit/theme.css`**

```css
/* 鼠尾草设计系统 token。值来自 docs/redesign/mockups/design-system.html。 */
:root {
  --kb-shell-from: #dde8e1;
  --kb-shell-to: #e8ebdc;
  --kb-surface: #ffffff;
  --kb-subtle: #f4f7f5;
  --kb-fg: #1f2a24;
  --kb-fg-muted: #66736b;
  --kb-fg-faint: #8a958e;
  --kb-primary: #3f7a5e;
  --kb-primary-hover: #346a51;
  --kb-on-primary: #ffffff;
  --kb-tint: #edf3ef;
  --kb-tint-fg: #2c5b45;
  --kb-line: #e9eeea;
  --kb-control: #dfe6e1;
  --kb-ring: rgb(63 122 94 / 0.18);
  --kb-overlay: rgb(255 255 255 / 0.9);
  --kb-danger: #c62828;
  --kb-danger-tint: #fdecec;
  --kb-warning: #c2410c;
  --kb-warning-tint: #fdeee6;
  --kb-success: #2f6b4f;
  --kb-success-tint: #e6f4ec;

  --kb-radius-control: 10px;
  --kb-radius-card: 14px;
  --kb-radius-surface: 12px;

  --kb-shadow-surface: 0 8px 28px rgb(30 60 40 / 0.1), 0 1px 2px rgb(30 60 40 / 0.06);
  --kb-shadow-card: 0 2px 10px rgb(30 60 40 / 0.06);
  --kb-shadow-overlay: 0 12px 32px rgb(30 60 40 / 0.16);

  --kb-dur-fast: 80ms;
  --kb-dur-overlay: 140ms;
  --kb-dur-panel: 220ms;
  --kb-ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);
  --kb-blur: 18px;

  --kb-font-ui: -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Noto Sans SC", sans-serif;
}

[data-theme="dark"] {
  --kb-shell-from: #1b2420;
  --kb-shell-to: #22261c;
  --kb-surface: #232a26;
  --kb-subtle: #29312c;
  --kb-fg: #e4ebe6;
  --kb-fg-muted: #a3afa8;
  --kb-fg-faint: #7d8982;
  --kb-primary: #7cc4a0;
  --kb-primary-hover: #92d1b1;
  --kb-on-primary: #10251b;
  --kb-tint: #2c3a33;
  --kb-tint-fg: #a8dcc0;
  --kb-line: #333d37;
  --kb-control: #36423b;
  --kb-ring: rgb(124 196 160 / 0.28);
  --kb-overlay: rgb(40 48 43 / 0.92);
  --kb-danger: #f28b82;
  --kb-danger-tint: #3a2523;
  --kb-warning: #f5a35c;
  --kb-warning-tint: #3a2c1e;
  --kb-success: #7cc4a0;
  --kb-success-tint: #22362c;

  --kb-shadow-surface: 0 8px 28px rgb(0 0 0 / 0.35);
  --kb-shadow-card: 0 1px 2px rgb(0 0 0 / 0.3);
  --kb-shadow-overlay: 0 12px 32px rgb(0 0 0 / 0.45);
}

@theme inline {
  --color-kb-shell-from: var(--kb-shell-from);
  --color-kb-shell-to: var(--kb-shell-to);
  --color-kb-surface: var(--kb-surface);
  --color-kb-subtle: var(--kb-subtle);
  --color-kb-fg: var(--kb-fg);
  --color-kb-fg-muted: var(--kb-fg-muted);
  --color-kb-fg-faint: var(--kb-fg-faint);
  --color-kb-primary: var(--kb-primary);
  --color-kb-primary-hover: var(--kb-primary-hover);
  --color-kb-on-primary: var(--kb-on-primary);
  --color-kb-tint: var(--kb-tint);
  --color-kb-tint-fg: var(--kb-tint-fg);
  --color-kb-line: var(--kb-line);
  --color-kb-control: var(--kb-control);
  --color-kb-ring: var(--kb-ring);
  --color-kb-overlay: var(--kb-overlay);
  --color-kb-danger: var(--kb-danger);
  --color-kb-danger-tint: var(--kb-danger-tint);
  --color-kb-warning: var(--kb-warning);
  --color-kb-warning-tint: var(--kb-warning-tint);
  --color-kb-success: var(--kb-success);
  --color-kb-success-tint: var(--kb-success-tint);
  --radius-kb-control: var(--kb-radius-control);
  --radius-kb-card: var(--kb-radius-card);
  --radius-kb-surface: var(--kb-radius-surface);
  --shadow-kb-surface: var(--kb-shadow-surface);
  --shadow-kb-card: var(--kb-shadow-card);
  --shadow-kb-overlay: var(--kb-shadow-overlay);
  --font-kb-ui: var(--kb-font-ui);
}

@utility bg-kb-shell {
  background: linear-gradient(140deg, var(--kb-shell-from), var(--kb-shell-to));
  @media (forced-colors: active) {
    background: Canvas;
  }
}

/* 只用于浮层、命令面板、Agent 面板头和浮动格式工具条；不要用在正文上。 */
@utility kb-glass {
  background: var(--kb-surface);
  @supports (backdrop-filter: blur(1px)) {
    background: var(--kb-overlay);
    backdrop-filter: blur(var(--kb-blur));
  }
  @media (prefers-reduced-transparency: reduce) {
    background: var(--kb-surface);
    backdrop-filter: none;
  }
  @media (forced-colors: active) {
    background: Canvas;
    backdrop-filter: none;
  }
}

@layer base {
  /* 未启用 Preflight，表单控件默认不继承字体。 */
  button, input, select, textarea {
    font: inherit;
    color: inherit;
  }
}
```

- [ ] **Step 6：在 `packages/ui/src/tailwind.css` 中，紧跟 `@import "tailwindcss/utilities.css" layer(utilities);` 之后加一行**

```css
@import "./kit/theme.css";
```

- [ ] **Step 7：桥接旧 token**

在 `packages/ui/src/tokens.css` 的浅色块和 `[data-theme="dark"]` 块里，把下列变量的值替换为右侧（两个块写法相同，因为 `--kb-*` 自身已区分明暗）。表中没有列出的变量保持原值不动。

| 旧变量 | 新值 |
| --- | --- |
| `--surface-base` | `var(--kb-subtle)` |
| `--surface-panel` | `var(--kb-subtle)` |
| `--surface-raised` | `var(--kb-surface)` |
| `--surface-hover` | `var(--kb-tint)` |
| `--surface-selected` | `var(--kb-tint)` |
| `--chrome-background` | `var(--kb-shell-from)` |
| `--text-primary` | `var(--kb-fg)` |
| `--text-secondary` | `var(--kb-fg-muted)` |
| `--text-muted` | `var(--kb-fg-muted)` |
| `--text-decorative` | `var(--kb-fg-faint)` |
| `--accent` | `var(--kb-primary)` |
| `--accent-hover` | `var(--kb-primary-hover)` |
| `--accent-contrast` | `var(--kb-on-primary)` |
| `--accent-surface` | `var(--kb-tint)` |
| `--accent-border` | `color-mix(in srgb, var(--kb-primary) 30%, transparent)` |
| `--border-subtle` | `var(--kb-line)` |
| `--border-faint` | `var(--kb-line)` |
| `--border-control` | `var(--kb-control)` |
| `--focus-ring` | `var(--kb-primary)` |
| `--status-danger` | `var(--kb-danger)` |
| `--status-danger-surface` | `var(--kb-danger-tint)` |
| `--status-warning` | `var(--kb-warning)` |
| `--status-success` | `var(--kb-success)` |

`--focus-ring` 旧用法是实色描边，所以指向 `--kb-primary` 而不是半透明的 `--kb-ring`。

- [ ] **Step 8：运行测试与类型检查**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit/theme.test.ts && cd ../.. && corepack pnpm --filter @dontskb/ui check && corepack pnpm --filter @dontskb/web check && corepack pnpm --filter @dontskb/web build:bundle`
Expected: 测试 5 个全部通过；两个 `check` 无输出错误；`build:bundle` 成功（证明 Tailwind 能解析 `theme.css`）。

- [ ] **Step 9：截图自查**

启动开发服务器（见任务 README 的“运行环境”），登录后截图首页与任意文章页（1280×800，浅色与暗色各一张）。期望：外观整体变成鼠尾草绿色调，文字清晰可读，没有出现看不见的文字或白底白字。

- [ ] **Step 10：提交**

```bash
git add packages/ui apps/web/package.json pnpm-lock.yaml apps/web/tests/unit/kit/theme.test.ts
git commit -m "feat(ui): 新增鼠尾草设计 token 并桥接旧主题变量"
```

---

### Task 2：基础控件

**Files:**
- Create: `packages/ui/src/kit/button.tsx`、`input.tsx`、`textarea.tsx`、`checkbox.tsx`、`switch.tsx`、`badge.tsx`、`kbd.tsx`、`segmented.tsx`、`select.tsx`
- Test: `apps/web/tests/unit/kit/controls.test.tsx`

**Interfaces:**
- Consumes: `cn`（Task 1）、`kb-*` Tailwind 名称。
- Produces:
  - `Button`：`React.ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; asChild?: boolean }`，默认 `variant='secondary'`、`size='md'`、`type='button'`。导出 `buttonVariants`。
  - `IconButton`：`Omit<ButtonProps, 'size' | 'children'> & { label: string; icon: React.ReactNode; size?: 'sm' | 'md' }`；`aria-label=label`，同时用 Tooltip 之外的 `title` 不设置（Tooltip 在 Task 3 由调用方包裹）。默认 `variant='ghost'`。
  - `Input`、`Textarea`：原生 props 透传；`aria-invalid` 为 true 时显示危险描边。
  - `Checkbox`、`Switch`：Radix 对应组件的 props 透传（`checked`、`onCheckedChange`、`disabled`、`aria-label` 等）。
  - `Badge`：`{ tone?: 'neutral' | 'primary' | 'warning' | 'danger' | 'success' } & React.ComponentProps<'span'>`。
  - `Kbd`：`React.ComponentProps<'kbd'>`。
  - `Segmented<T extends string>`：`{ value: T; onValueChange: (value: T) => void; options: ReadonlyArray<{ value: T; label: string }>; 'aria-label': string; size?: 'sm' | 'md' }`；基于 Radix `ToggleGroup` 单选，不允许取消选中。
  - `Select`、`SelectTrigger`、`SelectValue`、`SelectContent`、`SelectItem`：shadcn 同名 API。

- [ ] **Step 1：写失败的测试 `apps/web/tests/unit/kit/controls.test.tsx`**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Switch } from '@dontskb/ui/kit/switch';

describe('kit controls', () => {
  it('renders a non-submitting primary button', async () => {
    const onClick = vi.fn();
    render(<form onSubmit={() => { throw new Error('submitted'); }}><Button variant="primary" onClick={onClick}>新建页面</Button></form>);
    const button = screen.getByRole('button', { name: '新建页面' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button.className).toContain('bg-kb-primary');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('labels icon buttons for assistive tech', () => {
    render(<IconButton label="打开 Agent" icon={<svg aria-hidden="true" />} />);
    expect(screen.getByRole('button', { name: '打开 Agent' })).toBeInTheDocument();
  });

  it('marks invalid inputs', () => {
    render(<Input aria-label="标题" aria-invalid="true" />);
    expect(screen.getByRole('textbox', { name: '标题' }).className).toContain('aria-invalid:border-kb-danger');
  });

  it('toggles switch and checkbox with the keyboard', async () => {
    function Harness() {
      const [on, setOn] = useState(false);
      const [checked, setChecked] = useState(false);
      return <><Switch aria-label="自动保存" checked={on} onCheckedChange={setOn} /><Checkbox aria-label="选中卡片" checked={checked} onCheckedChange={value => setChecked(value === true)} /></>;
    }
    render(<Harness />);
    const toggle = screen.getByRole('switch', { name: '自动保存' });
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    const box = screen.getByRole('checkbox', { name: '选中卡片' });
    box.focus();
    await userEvent.keyboard(' ');
    expect(box).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps exactly one segmented option selected', async () => {
    function Harness() {
      const [value, setValue] = useState<'light' | 'dark' | 'system'>('system');
      return <Segmented aria-label="主题" value={value} onValueChange={setValue} options={[{ value: 'light', label: '浅色' }, { value: 'dark', label: '暗色' }, { value: 'system', label: '跟随系统' }]} />;
    }
    render(<Harness />);
    const group = screen.getByRole('group', { name: '主题' });
    const system = screen.getByRole('radio', { name: '跟随系统' });
    expect(system).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(system);
    expect(system).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: '暗色' }));
    expect(screen.getByRole('radio', { name: '暗色' })).toHaveAttribute('aria-checked', 'true');
    expect(group).toBeInTheDocument();
  });

  it('renders badge tones with text', () => {
    render(<Badge tone="warning">未保存</Badge>);
    expect(screen.getByText('未保存').className).toContain('bg-kb-warning-tint');
  });
});
```

Radix ToggleGroup 单选时子项角色为 `radio`、容器为 `group`；若所用版本角色不同，以 Radix 实际输出为准修改断言，但“始终有且只有一个选中”的行为不能放宽。

- [ ] **Step 2：运行，确认失败**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit/controls.test.tsx`
Expected: FAIL（模块不存在）。

- [ ] **Step 3：实现 `packages/ui/src/kit/button.tsx`（作为其余组件的写法范例）**

```tsx
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border-0 font-medium',
    'transition-colors duration-(--kb-dur-fast) select-none cursor-pointer',
    'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring',
    'disabled:pointer-events-none disabled:opacity-50',
    'pointer-coarse:min-h-11',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover',
        secondary: 'bg-kb-tint text-kb-tint-fg hover:bg-kb-tint/70',
        ghost: 'bg-transparent text-kb-fg hover:bg-kb-subtle',
        danger: 'bg-kb-danger-tint text-kb-danger hover:bg-kb-danger-tint/70',
      },
      size: {
        sm: 'h-7 px-3 text-[12px]',
        md: 'h-8 px-3.5 text-[13px]',
        lg: 'h-10 px-5 text-[14px]',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button';
  return (
    <Component
      data-slot="button"
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

const iconSizes = { sm: 'size-7 px-0', md: 'size-8 px-0' } as const;

export type IconButtonProps = Omit<ButtonProps, 'size' | 'children' | 'asChild'> & {
  label: string;
  icon: ReactNode;
  size?: keyof typeof iconSizes;
};

export function IconButton({ label, icon, size = 'md', variant = 'ghost', className, ...props }: IconButtonProps) {
  return (
    <Button aria-label={label} variant={variant} className={cn(iconSizes[size], 'rounded-kb-control', 'pointer-coarse:min-w-11', className)} {...props}>
      {icon}
    </Button>
  );
}
```

- [ ] **Step 4：实现其余基础控件**

先在 `packages/ui` 下用 shadcn CLI 取得源码作为起点，再改写：

```bash
cd packages/ui
corepack pnpm dlx shadcn@latest add input textarea checkbox switch badge kbd toggle-group select --yes --path src/kit/_shadcn
```

（若 CLI 需要 `components.json`，先运行 `corepack pnpm dlx shadcn@latest init`，选择 Radix 与 Tailwind v4，生成后删除 CLI 写入的、本计划没有列出的文件和全局 CSS 改动。）

改写规则（每个组件都要做）：

1. 文件移到 `src/kit/<name>.tsx`（`toggle-group` 对应 `segmented.tsx`，并按 Interfaces 封装成 `Segmented`），删除 `src/kit/_shadcn`。
2. `@/lib/utils` 改为 `./cn`；`@radix-ui/react-*` 改为 `import { X } from 'radix-ui'`。
3. 颜色类名按下表替换，不能留下任何 shadcn 原名：

| shadcn | kit |
| --- | --- |
| `bg-background` | `bg-kb-surface` |
| `text-foreground`、`text-popover-foreground`、`text-card-foreground` | `text-kb-fg` |
| `bg-muted` | `bg-kb-subtle` |
| `text-muted-foreground` | `text-kb-fg-muted` |
| `bg-primary` / `text-primary-foreground` | `bg-kb-primary` / `text-kb-on-primary` |
| `bg-accent` / `text-accent-foreground` | `bg-kb-tint` / `text-kb-tint-fg` |
| `bg-secondary` / `text-secondary-foreground` | `bg-kb-tint` / `text-kb-tint-fg` |
| `border`（未指定颜色）、`border-border` | `border border-kb-line` |
| `border-input` | `border-kb-control` |
| `ring-ring`、`ring-ring/50` | `ring-kb-ring` |
| `bg-popover` | `kb-glass` |
| `bg-destructive`、`text-destructive`、`border-destructive` | `bg-kb-danger`、`text-kb-danger`、`border-kb-danger` |
| `rounded-md`、`rounded-lg`（控件） | `rounded-kb-control` |
| `shadow-xs`、`shadow-sm` | 删除（控件不用阴影） |

4. 尺寸：输入框与 Select 触发器高 34px（`h-[34px]`），内边距 `px-3`，字号 13px，背景 `bg-kb-subtle/60`，聚焦 `focus-visible:border-kb-primary focus-visible:ring-[3px] focus-visible:ring-kb-ring`；`aria-invalid:border-kb-danger`。Switch 34×20，选中 `bg-kb-primary`。Checkbox 16px、圆角 5px，选中 `bg-kb-primary` 配 lucide `Check` 图标。Badge 全圆、`px-2.5 text-[11.5px]`，tone 映射：neutral `bg-kb-subtle text-kb-fg-muted`、primary `bg-kb-tint text-kb-tint-fg`、warning `bg-kb-warning-tint text-kb-warning`、danger `bg-kb-danger-tint text-kb-danger`、success `bg-kb-success-tint text-kb-success`。Segmented 外框 `bg-kb-subtle rounded-full p-[3px]`，选中项 `bg-kb-surface shadow-kb-card font-semibold`。
5. 每个组件根元素加 `data-slot="<name>"`；所有可交互元素加 `pointer-coarse:min-h-11`（Checkbox 用外扩点击区，不放大视觉）。

- [ ] **Step 5：运行测试与类型检查**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit && cd ../.. && corepack pnpm --filter @dontskb/ui check && corepack pnpm --filter @dontskb/web check`
Expected: `tests/unit/kit` 全部通过（theme 5 个 + controls 6 个）；类型检查无错误。

- [ ] **Step 6：确认没有残留 shadcn 原色名**

Run: `grep -rnE "\b(bg|text|border|ring)-(background|foreground|muted|primary|accent|secondary|popover|card|destructive|input|ring)\b" packages/ui/src/kit || echo clean`
Expected: 输出 `clean`。

- [ ] **Step 7：提交**

```bash
git add packages/ui/src/kit apps/web/tests/unit/kit/controls.test.tsx packages/ui/package.json pnpm-lock.yaml
git commit -m "feat(ui): 新增设计系统基础控件"
```

---

### Task 3：浮层组件与动效预设

**Files:**
- Create: `packages/ui/src/kit/motion.ts`、`dropdown-menu.tsx`、`context-menu.tsx`、`popover.tsx`、`tooltip.tsx`、`dialog.tsx`、`sheet.tsx`、`toaster.tsx`
- Test: `apps/web/tests/unit/kit/overlays.test.tsx`

**Interfaces:**
- Consumes: `cn`、`Button`、`IconButton`（Task 2）。
- Produces:
  - `motion.ts`：`overlayMotion`（`{ initial, animate, exit, transition }`，淡入并上移 4px，140ms）、`panelMotion`（从右滑入 24px，spring `{ type: 'spring', stiffness: 420, damping: 38 }`）、`usePrefersReducedMotion(): boolean`。
  - `DropdownMenu`、`DropdownMenuTrigger`、`DropdownMenuContent`、`DropdownMenuItem`（额外 props：`shortcut?: string`、`tone?: 'default' | 'danger'`）、`DropdownMenuSeparator`、`DropdownMenuLabel`。
  - `ContextMenu` 系列：同上命名规则。
  - `Popover`、`PopoverTrigger`、`PopoverContent`。
  - `TooltipProvider`、`Tooltip`（`{ content: ReactNode; shortcut?: string; children: ReactElement; side?: 'top' | 'right' | 'bottom' | 'left' }`，`delayDuration` 400ms）。
  - `Dialog`、`DialogTrigger`、`DialogContent`（`{ size?: 'sm' | 'md' | 'lg' | 'xl' }`，对应最大宽 400/560/760/1100px）、`DialogHeader`、`DialogTitle`、`DialogDescription`、`DialogFooter`、`DialogClose`。
  - `Sheet`、`SheetContent`（`{ side: 'left' | 'right' | 'bottom' }`）、`SheetTitle`。
  - `Toaster`（放在应用根部一次）与 `toast`（从 sonner 再导出）。

- [ ] **Step 1：写失败的测试 `apps/web/tests/unit/kit/overlays.test.tsx`**

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@dontskb/ui/kit/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';

describe('kit overlays', () => {
  it('opens a menu from the keyboard, shows shortcuts and returns focus', async () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button>更多</Button></DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem shortcut="⌘R" onSelect={onSelect}>重命名</DropdownMenuItem>
          <DropdownMenuItem tone="danger">移到回收站</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const trigger = screen.getByRole('button', { name: '更多' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(menu.className).toContain('kb-glass');
    expect(screen.getByText('⌘R')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /移到回收站/ }).className).toContain('text-kb-danger');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('requires a title on dialogs and closes with Escape', async () => {
    render(
      <Dialog>
        <DialogTrigger asChild><Button>打开历史</Button></DialogTrigger>
        <DialogContent size="xl">
          <DialogTitle>历史版本</DialogTitle>
          <DialogDescription>选择一个版本查看差异</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole('button', { name: '打开历史' });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: '历史版本' });
    expect(dialog.className).toContain('max-w-[1100px]');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('shows tooltip content with its shortcut on focus', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="打开 Agent" shortcut="⌘J"><Button>Agent</Button></Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('打开 Agent');
    expect(screen.getAllByText('⌘J').length).toBeGreaterThan(0);
  });
});
```

`Tooltip` 组件的 `TooltipProvider` 需要支持 `delayDuration` 透传（测试中设为 0）。

- [ ] **Step 2：运行，确认失败**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit/overlays.test.tsx`
Expected: FAIL（模块不存在）。

- [ ] **Step 3：实现 `packages/ui/src/kit/motion.ts`**

```ts
import { useEffect, useState } from 'react';

const reducedQuery = '(prefers-reduced-motion: reduce)';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => globalThis.matchMedia?.(reducedQuery).matches ?? false);
  useEffect(() => {
    const query = globalThis.matchMedia?.(reducedQuery);
    if (!query) return;
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

export const overlayMotion = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 4 },
  transition: { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] },
} as const;

export const panelMotion = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 24 },
  transition: { type: 'spring', stiffness: 420, damping: 38 },
} as const;
```

- [ ] **Step 4：实现浮层组件**

```bash
cd packages/ui
corepack pnpm dlx shadcn@latest add dropdown-menu context-menu popover tooltip dialog sheet sonner --yes --path src/kit/_shadcn
```

按 Task 2 Step 4 的改写规则 1–3 与颜色表处理，另外：

1. 菜单、Popover、Tooltip、Select 内容：`kb-glass rounded-kb-card border border-kb-line shadow-kb-overlay p-1.5`；菜单项 `rounded-[8px] px-2.5 py-1.5 text-[13px]`，高亮 `data-highlighted:bg-kb-tint`；`shortcut` 渲染在右侧 `ml-auto text-[11px] text-kb-fg-faint`；`tone="danger"` 加 `text-kb-danger`。
2. 入场动画用 CSS（Radix 的 `data-state`），不要用 JS 动画：`data-[state=open]:animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)]`，并在 `theme.css` 增加对应 `@keyframes kb-overlay-in { from { opacity: 0; transform: translateY(4px); } }`；在 `@media (prefers-reduced-motion: reduce)` 中把这些动画设为 `none`。`motion.ts` 的预设留给后续子项目的面板和列表使用。
3. Dialog：遮罩 `bg-[rgb(20_30_25/0.28)]`，遮罩可以 `backdrop-blur-[3px]`；内容实色 `bg-kb-surface rounded-[16px] shadow-kb-overlay`，**不能**在内容本身加 `backdrop-filter`（会改变内部 fixed 菜单的定位）。`size` 映射 `sm: max-w-[400px]`、`md: max-w-[560px]`、`lg: max-w-[760px]`、`xl: max-w-[1100px]`。右上角关闭按钮用 `IconButton`，`label="关闭"`，图标 lucide `X`。
4. Sheet：用于手机抽屉和窄屏右侧面板；`left` 宽 `min(86vw,320px)`，`right` 宽 `min(92vw,380px)`，`bottom` 最大高 `85dvh`、顶部圆角 16px。
5. Toaster：sonner 位置 `bottom-center`；样式为深色全圆胶囊（浅色主题 `bg-kb-fg text-kb-surface`，暗色主题相同 token 自动反转），动作按钮文字下划线。导出 `toast`。
6. Tooltip：`kb-glass`，文字 12px；`shortcut` 以 `Kbd` 渲染在文字右侧。

- [ ] **Step 5：运行测试与类型检查**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit && cd ../.. && corepack pnpm --filter @dontskb/ui check && corepack pnpm --filter @dontskb/web check`
Expected: kit 测试全部通过（theme 5、controls 6、overlays 3）；类型检查无错误。

- [ ] **Step 6：重复 Task 2 Step 6 的残留色名检查**，期望 `clean`。

- [ ] **Step 7：提交**

```bash
git add packages/ui/src/kit apps/web/tests/unit/kit/overlays.test.tsx packages/ui/package.json pnpm-lock.yaml
git commit -m "feat(ui): 新增设计系统浮层组件与动效预设"
```

---

### Task 4：标签页与命令面板原语

**Files:**
- Create: `packages/ui/src/kit/tabs.tsx`、`packages/ui/src/kit/command.tsx`
- Test: `apps/web/tests/unit/kit/command.test.tsx`

**Interfaces:**
- Consumes: `cn`、`Dialog` 系列、`Kbd`。
- Produces:
  - `Tabs`、`TabsList`（`{ variant?: 'pill' | 'underline' }`，默认 `pill`）、`TabsTrigger`、`TabsContent`。
  - `Command`、`CommandInput`、`CommandList`、`CommandEmpty`、`CommandGroup`、`CommandItem`（额外 `shortcut?: string`、`hint?: string`，`hint` 显示在标题上方的次级小字，用于页面路径）、`CommandSeparator`。
  - `CommandDialog`：`{ open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode; footer?: ReactNode }`；宽 680px、顶部距视口 12vh、`kb-glass`；`title` 作为视觉隐藏的对话框标题。

- [ ] **Step 1：写失败的测试 `apps/web/tests/unit/kit/command.test.tsx`**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@dontskb/ui/kit/command';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';

describe('kit command and tabs', () => {
  it('filters items, moves with arrows and selects with Enter', async () => {
    const onSelect = vi.fn();
    render(
      <CommandDialog open onOpenChange={() => undefined} title="搜索或执行命令">
        <CommandInput placeholder="搜索页面、卡片或命令" />
        <CommandList>
          <CommandEmpty>没有找到结果</CommandEmpty>
          <CommandGroup heading="页面">
            <CommandItem hint="读书笔记" onSelect={() => onSelect('a')}>思考，快与慢</CommandItem>
            <CommandItem onSelect={() => onSelect('b')}>周报</CommandItem>
          </CommandGroup>
          <CommandGroup heading="命令">
            <CommandItem shortcut="⌘N" onSelect={() => onSelect('new')}>新建页面</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>,
    );
    expect(screen.getByRole('dialog', { name: '搜索或执行命令' })).toBeInTheDocument();
    expect(screen.getByText('读书笔记')).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText('搜索页面、卡片或命令'), '新建');
    expect(screen.queryByText('周报')).not.toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('new');
    await userEvent.clear(screen.getByPlaceholderText('搜索页面、卡片或命令'));
    await userEvent.type(screen.getByPlaceholderText('搜索页面、卡片或命令'), 'zzz');
    expect(screen.getByText('没有找到结果')).toBeInTheDocument();
  });

  it('switches tabs with arrow keys', async () => {
    render(
      <Tabs defaultValue="outline">
        <TabsList aria-label="页面详情"><TabsTrigger value="outline">目录</TabsTrigger><TabsTrigger value="refs">引用</TabsTrigger></TabsList>
        <TabsContent value="outline">目录内容</TabsContent>
        <TabsContent value="refs">引用内容</TabsContent>
      </Tabs>,
    );
    screen.getByRole('tab', { name: '目录' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: '引用' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('引用内容')).toBeVisible();
  });
});
```

jsdom 中 cmdk 依赖 `ResizeObserver` 与 `scrollIntoView`；若报缺失，在测试文件顶部用 `beforeAll` 为 `globalThis.ResizeObserver` 提供空实现、为 `Element.prototype.scrollIntoView` 提供空函数，不要改全局 setup。

- [ ] **Step 2：运行，确认失败**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit/command.test.tsx`
Expected: FAIL（模块不存在）。

- [ ] **Step 3：实现**

```bash
cd packages/ui
corepack pnpm dlx shadcn@latest add tabs command --yes --path src/kit/_shadcn
```

按 Task 2 Step 4 的改写规则处理，另外：

1. `TabsList` pill：`bg-kb-subtle rounded-full p-[3px]`，选中 `bg-kb-surface shadow-kb-card`；underline：底部 1px `border-kb-line`，选中项 2px `border-kb-primary`。
2. `CommandDialog` 基于 Task 3 的 `Dialog`，内容改用 `kb-glass rounded-[16px]`，不加遮罩模糊以外的效果；输入框 46px 高、无边框、底部 1px 分隔线；分组标题 11.5px `text-kb-fg-muted`；选中项左侧 2px `bg-kb-primary` 竖线并 `bg-kb-tint`；`hint` 渲染在标题上方，`text-[11.5px] text-kb-fg-faint`；`footer` 渲染在底部 36px 栏，次级面背景。
3. `title` 用视觉隐藏元素渲染为 `DialogTitle`。

- [ ] **Step 4：运行全部 kit 测试与类型检查**

Run: `cd apps/web && corepack pnpm exec vitest run tests/unit/kit && cd ../.. && corepack pnpm --filter @dontskb/ui check && corepack pnpm --filter @dontskb/web check`
Expected: kit 测试全部通过（16 个）；类型检查无错误。

- [ ] **Step 5：重复 Task 2 Step 6 的残留色名检查**，期望 `clean`。

- [ ] **Step 6：提交**

```bash
git add packages/ui/src/kit apps/web/tests/unit/kit/command.test.tsx pnpm-lock.yaml packages/ui/package.json
git commit -m "feat(ui): 新增设计系统标签页与命令面板"
```

---

### Task 5：组件画廊页、截图检查与设计系统文档

**Files:**
- Create: `apps/web/src/features/dev/design-system-page.tsx`
- Modify: `apps/web/src/app/app.tsx`（在 `loginRoute` 定义之后新增 `devDesignSystemRoute`，在 `routeTree` 的 `addChildren([...])` 中以 `...(devDesignSystemRoute ? [devDesignSystemRoute] : [])` 追加）
- Create: `apps/web/tests/e2e/redesign/design-system.spec.ts`
- Create: `docs/design/design-system.md`
- Modify: `docs/README.md`（在设计相关条目处加入新文档链接；旧 `DESIGN.md` 链接保留到子项目 7）

**Interfaces:**
- Consumes: Task 1–4 的全部组件。
- Produces: 开发环境路由 `/dev/design-system`（无需登录）；URL 参数 `?theme=dark` 时页面加载后设置 `document.documentElement.dataset.theme = 'dark'`。
- 注意：`apps/web/src/render-app.tsx:13` 在启动时调用 `applyTheme()`，`apps/web/src/app/theme.ts` 会在系统明暗变化时重新应用。画廊在 `useLayoutEffect` 中读取 URL 参数并设置 `dataset.theme`，卸载时恢复为 `applyTheme()` 的结果；不要修改 `theme.ts` 或偏好逻辑。

- [ ] **Step 1：写画廊页 `apps/web/src/features/dev/design-system-page.tsx`**

页面结构与 [design-system.html](../../redesign/mockups/design-system.html) 一一对应，从上到下：

1. 外层 `min-h-dvh bg-kb-shell p-2 font-kb-ui text-kb-fg`；内部一张 `bg-kb-surface rounded-kb-surface shadow-kb-surface p-6` 的内容面。
2. 顶部一行：标题“设计系统”（18px/600）与一个 `Segmented`（浅色 / 暗色），切换时写 `document.documentElement.dataset.theme`。
3. “颜色”区：对 Task 1 的 22 个 token 各渲染一个色块（92px 宽、46px 高、圆角 10px、`border border-kb-line`）与名称，名称用 `--kb-xxx` 文本。
4. “字体”区：文章标题 28/650、面板标题 18/600、正文 16/行高 1.8、界面文字 13、辅助文字 12（`text-kb-fg-muted`）各一行，中文示例文字。
5. “按钮”区：四种 variant × 三种 size，再加 disabled 一行和三个 `IconButton`（lucide `Star`、`Info`、`Sparkles`，分别包在 `Tooltip` 里：收藏 / 详情 ⌘⇧I / Agent ⌘J）。
6. “表单”区：`Input`（普通、placeholder、`aria-invalid`）、`Textarea`、`Select`（三项）、`Checkbox`、`Switch`、`Segmented`（窄 / 标准 / 宽）、`Badge` 五种 tone（标签、待确认、未保存、失败、已保存）、`Kbd`（⌘K）。
7. “浮层”区：触发按钮分别打开 `DropdownMenu`（重命名 ⌘R、移动到…、复制链接 ⌘L、分隔线、移到回收站 danger）、`Popover`、`Dialog`（size xl，标题“历史版本”）、`Sheet`（right）、`toast('已移到回收站', { action: { label: '撤销', onClick: () => undefined } })`、`CommandDialog`（页面组 3 项带 hint、命令组 2 项带 shortcut、footer 显示“↑↓ 选择 · Enter 打开 · Esc 关闭”）。
8. “卡片”区：一张 `rounded-kb-card border border-kb-line bg-kb-surface shadow-kb-card p-4` 的示例卡片。

页面挂载 `TooltipProvider` 与 `Toaster`。所有示例文字用中文，不包含任何真实用户数据。

- [ ] **Step 2：注册开发路由（`apps/web/src/app/app.tsx`）**

```tsx
const devDesignSystemRoute = import.meta.env.DEV
  ? createRoute({
      getParentRoute: () => rootRoute,
      path: '/dev/design-system',
      component: lazyRouteComponent(() => import('../features/dev/design-system-page'), 'DesignSystemPage'),
    })
  : null;
```

`lazyRouteComponent` 从 `@tanstack/react-router` 导入（若该文件已导入则复用）。`routeTree` 改为：

```tsx
const routeTree = rootRoute.addChildren([
  personalAgentRoute,
  toolRoute,
  settingsRoute,
  workspaceRoute,
  capturesRoute,
  captureDetailRoute,
  documentRoute,
  authorizeDeviceRoute,
  loginRoute,
  ...(devDesignSystemRoute ? [devDesignSystemRoute] : []),
]);
```

确认根路由的登录守卫不会把 `/dev/design-system` 重定向到登录页；如果会，在守卫的公开路径判断中加入该路径（仅 DEV）。

- [ ] **Step 3：写 E2E `apps/web/tests/e2e/redesign/design-system.spec.ts`**

```ts
import { expect, test } from '@playwright/test';

const shots = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';

for (const theme of ['light', 'dark'] as const) {
  test(`design system gallery renders in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/dev/design-system?theme=${theme}`);
    await expect(page.getByRole('heading', { name: '设计系统' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const primary = page.getByRole('button', { name: '主要按钮' }).first();
    const background = await primary.evaluate(node => getComputedStyle(node).backgroundColor);
    expect(background).toBe(theme === 'light' ? 'rgb(63, 122, 94)' : 'rgb(124, 196, 160)');
    await page.screenshot({ path: `${shots}/design-system-${theme}.png`, fullPage: true });
  });
}

test('menus open with the keyboard and stay inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/dev/design-system');
  const trigger = page.getByRole('button', { name: '打开菜单' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.screenshot({ path: `${shots}/design-system-mobile.png`, fullPage: true });
});

test('reduced motion disables overlay animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dev/design-system');
  await page.getByRole('button', { name: '打开菜单' }).click();
  const animation = await page.getByRole('menu').evaluate(node => getComputedStyle(node).animationName);
  expect(animation).toBe('none');
});
```

画廊中“打开菜单”按钮的可访问名称必须就是“打开菜单”，主要按钮示例文字必须是“主要按钮”。

- [ ] **Step 4：运行 E2E**

Run（开发服务器已按 README 启动在 5174）：`cd apps/web && E2E_BASE_URL=http://localhost:5174 corepack pnpm exec playwright test tests/e2e/redesign/design-system.spec.ts`
Expected: 4 个测试通过；`test-results/redesign/` 下生成 `design-system-light.png`、`design-system-dark.png`、`design-system-mobile.png`。

- [ ] **Step 5：对照视觉稿自查**

打开三张截图与 `docs/redesign/mockups/design-system.html`（用浏览器直接打开该 HTML）并排比较：配色、圆角、按钮形状、菜单磨砂、提示条形状一致；暗色下所有文字可读；375px 下无横向滚动。发现差异先修正再继续。

- [ ] **Step 6：写 `docs/design/design-system.md`**

内容（中文，简洁）：
1. 一句话说明与规格链接、视觉稿链接、画廊路由 `/dev/design-system`。
2. token 表：名称、浅色值、暗色值、用途（直接列出 Task 1 的 22 个颜色及圆角、阴影、时长）。
3. 使用规则：只用 `kb-` 名称；不写裸色值；磨砂（`kb-glass`）的适用范围；状态色必须配文字；`pointer-coarse` 44px；不对 Dialog 内容加 `backdrop-filter`。
4. 组件清单：每个 `@dontskb/ui/kit/<name>` 一行，说明用途与关键 props。
5. 迁移说明：旧组件与旧 token 仍在，旧 token 已桥接到 `--kb-*`；后续子项目逐页替换，子项目 7 删除旧系统。

然后在 `docs/README.md` 的设计相关位置加一行链接到该文档。

- [ ] **Step 7：全量验证**

Run:
```bash
corepack pnpm --filter @dontskb/ui check
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/browser-extension check
git diff --check
```
Expected: 全部通过。`@dontskb/web test` 中旧用例若因桥接后的颜色值断言失败（例如断言旧的 `#0f766e`），只修改这些断言为新的 token 值，并在提交说明里列出改了哪些用例；不得删除行为测试。

- [ ] **Step 8：提交**

```bash
git add apps/web/src/features/dev apps/web/src/app/app.tsx apps/web/tests/e2e/redesign docs/design/design-system.md docs/README.md
git commit -m "feat(web): 新增设计系统画廊页与说明文档"
```

---

## 子项目验收（由 Claude 执行）

1. `git log main..redesign` 只包含计划文档提交与本计划的 5 个任务提交（允许 Codex 自修复的追加提交），diff 不触及 Global Constraints 禁止的路径。
2. 重跑 Task 5 Step 7 的全部命令与 Step 4 的 E2E。
3. 亲自截图 `/dev/design-system`（1280 浅色、1280 暗色、375）并与 `design-system.html` 对比；登录后截图首页与一篇文章，确认旧界面已换成鼠尾草色调且无不可读文字。
4. 结论与截图路径写入 `docs/superpowers/reports/2026-11-08-redesign-01-design-system.md`。
