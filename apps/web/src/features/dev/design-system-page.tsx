import { AtmosphereBackdrop, type AtmosphereVariant } from '@dontskb/ui/kit/atmosphere';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Combobox } from '@dontskb/ui/kit/combobox';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@dontskb/ui/kit/command';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@dontskb/ui/kit/context-menu';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Figure } from '@dontskb/ui/kit/figure';
import { GlassPanel } from '@dontskb/ui/kit/glass-panel';
import { Input } from '@dontskb/ui/kit/input';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { ListPanel, ListRow, SingleRowPanel, Stamps, StatTile } from '@dontskb/ui/kit/list-row';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@dontskb/ui/kit/sheet';
import { Switch } from '@dontskb/ui/kit/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { BookOpen, FileText, Home, Inbox, Info, Plus, Search, Settings, Sparkles, Star } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import { applyTheme } from '../../app/theme';
import { notify } from '../../ui/notifications';
import { ChainOfThought, ChainOfThoughtStep } from '../personal-agent/cuelark/chain-of-thought';
import { Reasoning } from '../personal-agent/cuelark/reasoning';

const nativeColors = [
  'canvas',
  'well',
  'hairline',
  'ink',
  'ink-2',
  'ink-3',
  'amber',
  'glow',
  'glow-hover',
  'on-glow',
  'mist',
  'dusk',
  'glass',
  'glass-clear',
  'glass-chrome',
  'reading-surface',
  'danger',
  'danger-solid',
  'success',
] as const;

const compatColors = [
  'surface',
  'subtle',
  'primary',
  'on-primary',
  'accent',
  'accent-soft',
  'accent-fg',
  'line',
  'line-strong',
  'control',
  'ring',
  'float-bg',
  'float-fg',
  'code-bg',
  'code-fg',
] as const;

const variants = [
  { value: 'primary', label: '主要按钮' },
  { value: 'secondary', label: '次要按钮' },
  { value: 'ghost', label: '文字按钮' },
  { value: 'danger', label: '危险按钮' },
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="m-0 pl-1 text-[15px] font-semibold text-kb-ink-2">{title}</h2>
      {children}
    </section>
  );
}

export function DesignSystemPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light',
  );
  const [atmosphere, setAtmosphere] = useState<AtmosphereVariant>('scenic');
  const [width, setWidth] = useState<'narrow' | 'standard' | 'wide'>('standard');
  const [activeTab, setActiveTab] = useState<'home' | 'inbox' | 'agent'>('home');
  const [targetPage, setTargetPage] = useState('writing-philosophy');
  const [commandOpen, setCommandOpen] = useState(false);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (root.dataset.theme !== theme) root.dataset.theme = theme;
    };
    apply();
    // 系统变化与账号偏好加载不能覆盖画廊的临时主题。
    const observer = new MutationObserver(apply);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      observer.disconnect();
      applyTheme();
    };
  }, [theme]);

  return (
    <TooltipProvider>
      <div className="relative isolate min-h-dvh font-kb-ui text-[13px] text-kb-ink">
        <AtmosphereBackdrop variant={atmosphere} fixed={false} />

        <main className="mx-auto max-w-[1040px] space-y-8 px-4 pt-5 pb-16 sm:px-6 sm:pt-7">
          {/* 透明浮动顶栏 */}
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="kb-glass-chrome inline-flex h-11 items-center gap-2 rounded-full px-3.5 text-[15px] font-semibold text-kb-ink">
                <Sparkles aria-hidden="true" className="size-3.5 text-kb-amber" />
                DontsKb
              </span>
              <div className="min-w-0">
                <h1 className="m-0 text-[28px] sm:text-[34px] font-bold leading-tight text-kb-ink">设计系统</h1>
                <p className="m-0 text-[13px] text-kb-ink-2">
                  Stringers Native（Liquid Glass · 方案 A）Token 与核心组件画廊
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Segmented
                aria-label="大气氛围"
                value={atmosphere}
                onValueChange={setAtmosphere}
                options={[
                  { value: 'scenic', label: 'Scenic' },
                  { value: 'quiet', label: 'Quiet' },
                  { value: 'warm-scenic', label: 'Warm' },
                ]}
              />
              <Segmented
                aria-label="主题"
                value={theme}
                onValueChange={setTheme}
                options={[
                  { value: 'light', label: '浅色' },
                  { value: 'dark', label: '暗色' },
                ]}
              />
              <Tooltip content="设置">
                <IconButton label="设置" variant="glass" size="lg" icon={<Settings aria-hidden="true" />} />
              </Tooltip>
            </div>
          </header>

          {/* Hero Block + Clear Glass 曲线面板 + Stat Tiles */}
          <section aria-label="Native Hero 示例" className="space-y-4">
            <div className="px-1 pt-2">
              <div className="text-[15px] sm:text-[17px] font-semibold text-kb-ink-2">今日写作 · 12 月 5 日</div>
              <Figure size="hero" value={14} unit="天" className="mt-1" />
              <p className="m-0 mt-1.5 text-[18px] sm:text-[20px] font-semibold text-kb-ink">
                连续写作第 14 天，今日已写 1,280 字
              </p>
              <p className="m-0 mt-1 text-[15px] text-kb-ink-2">比昨日多 320 字 · 收集箱有 3 条待整理</p>
            </div>

            <div className="grid gap-3.5 lg:grid-cols-12">
              <GlassPanel material="clear" radius="hero" className="p-5 lg:col-span-7">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] sm:text-[17px] font-semibold text-kb-ink">写作节奏</span>
                  <span className="text-[14px] sm:text-[15px] text-kb-ink-2">本周稳步上升 · 7 日曲线</span>
                </div>
                <div className="my-4">
                  <svg
                    viewBox="0 0 320 96"
                    className="h-[96px] w-full overflow-visible"
                    role="img"
                    aria-label="最近 7 日写作曲线示例"
                  >
                    <defs>
                      <linearGradient id="native-area-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--kb-glow)" stopOpacity="0.42" />
                        <stop offset="100%" stopColor="var(--kb-glow)" stopOpacity="0.04" />
                      </linearGradient>
                      <radialGradient id="native-now-glow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="var(--kb-glow)" stopOpacity="0.8" />
                        <stop offset="100%" stopColor="var(--kb-glow)" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    <line x1="12" y1="82" x2="308" y2="82" stroke="var(--kb-hairline)" strokeWidth="1" />
                    <path
                      d="M12 72 C64 66, 98 52, 142 46 C178 40, 206 28, 232 26 L232 82 L12 82 Z"
                      fill="url(#native-area-fill)"
                    />
                    <path
                      d="M12 72 C64 66, 98 52, 142 46 C178 40, 206 28, 232 26"
                      fill="none"
                      stroke="var(--kb-amber)"
                      strokeWidth="2.75"
                      strokeLinecap="round"
                    />
                    <path
                      d="M232 26 C258 24, 282 20, 308 18"
                      fill="none"
                      stroke="var(--kb-ink-3)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray="0.1 7"
                    />
                    <circle
                      cx="12"
                      cy="82"
                      r="4"
                      fill="var(--kb-canvas)"
                      stroke="var(--kb-hairline)"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="308"
                      cy="82"
                      r="4"
                      fill="var(--kb-canvas)"
                      stroke="var(--kb-hairline)"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="232"
                      cy="26"
                      r="26"
                      fill="url(#native-now-glow)"
                      className="kb-now-glow origin-[232px_26px]"
                    />
                    <circle cx="232" cy="26" r="9.5" fill="#ffffff" />
                    <circle cx="232" cy="26" r="5.5" fill="var(--kb-amber)" />
                  </svg>
                </div>
                <Stamps
                  items={[
                    { label: '本周字数', value: '6,420' },
                    { label: '活跃文档', value: '8 篇' },
                    { label: '待整理', value: '3 条' },
                  ]}
                />
              </GlassPanel>

              <div className="grid content-start gap-3.5 lg:col-span-5">
                <div className="grid grid-cols-2 gap-3.5">
                  <StatTile label="累计文档" value={48} unit="篇" note="本月新增 6 篇" />
                  <StatTile
                    label="专注时长"
                    parts={[
                      { value: 6, unit: 'h' },
                      { value: 37, unit: 'm' },
                    ]}
                    note="本周写作记录"
                  />
                </div>
                <SingleRowPanel
                  icon={<Sparkles aria-hidden="true" />}
                  title="Agent 整理助手"
                  subtitle="3 条新收集可自动归入「知识架构」"
                  onClick={() =>
                    notify({ topic: 'design-system-demo', tone: 'success', message: '已准备整理 3 条收集' })
                  }
                />
              </div>
            </div>
          </section>

          {/* 列表面板与四级材质 */}
          <Section title="四级材质与列表面板">
            <div className="grid gap-3.5 md:grid-cols-2">
              <ListPanel>
                <ListRow
                  icon={<FileText aria-hidden="true" />}
                  title="Native 设计语言与写作体验"
                  subtitle="编辑中 · 刚刚"
                  trailing="1,840 字"
                  state="current"
                  chevron
                  onClick={() => undefined}
                />
                <ListRow
                  icon={<BookOpen aria-hidden="true" />}
                  title="离线草稿与版本投影契约"
                  subtitle="知识架构"
                  trailing="昨天"
                  chevron
                  onClick={() => undefined}
                />
                <ListRow
                  icon={<Inbox aria-hidden="true" />}
                  title="2026 年度阅读清单"
                  subtitle="已归档"
                  trailing="12 月 3 日"
                  state="inactive"
                  chevron
                  onClick={() => undefined}
                />
              </ListPanel>

              <div className="grid grid-cols-2 gap-3.5">
                <GlassPanel material="glass" radius="tile" className="p-4">
                  <div className="text-[13px] font-semibold text-kb-ink-2">kb-glass-panel</div>
                  <div className="mt-1 text-[15px] font-semibold text-kb-ink">标准磨砂玻璃</div>
                  <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.72 / 0.60 · 24px 模糊 · 顶光白边</p>
                </GlassPanel>
                <GlassPanel material="clear" radius="tile" className="p-4">
                  <div className="text-[13px] font-semibold text-kb-ink-2">kb-glass-clear</div>
                  <div className="mt-1 text-[15px] font-semibold text-kb-ink">清透大气玻璃</div>
                  <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.50 / 0.40 · Scenic 首张卡片</p>
                </GlassPanel>
                <GlassPanel material="chrome" radius="tile" className="p-4">
                  <div className="text-[13px] font-semibold text-kb-ink-2">kb-glass-chrome</div>
                  <div className="mt-1 text-[15px] font-semibold text-kb-ink">高可读 Chrome</div>
                  <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.82 / 0.78 · 26px · 底栏与菜单</p>
                </GlassPanel>
                <GlassPanel material="reading" radius="hero" className="p-4">
                  <div className="text-[13px] font-semibold text-kb-ink-2">kb-reading-sheet</div>
                  <div className="mt-1 text-[15px] font-semibold text-kb-ink">方案 A 实感纸面</div>
                  <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.92 暖白/黑曜石 · 零模糊干扰</p>
                </GlassPanel>
              </div>
            </div>
          </Section>

          {/* 按钮与浮动玻璃 Chrome */}
          <Section title="按钮与胶囊 Chrome">
            <GlassPanel radius="panel" className="space-y-4 p-5">
              {(['sm', 'md', 'lg'] as const).map(size => (
                <div key={size} className="flex flex-wrap items-center gap-3">
                  {variants.map(({ value, label }) => (
                    <Button key={value} variant={value} size={size}>
                      {label}
                    </Button>
                  ))}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                {variants.map(({ value, label }) => (
                  <Button key={value} variant={value} disabled>
                    {label} · 禁用
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Tooltip content="收藏">
                  <IconButton
                    label="收藏"
                    variant="glass"
                    size="lg"
                    icon={<Star aria-hidden="true" strokeWidth={1.75} />}
                  />
                </Tooltip>
                <Tooltip content="详情" shortcut="⌘⇧I">
                  <IconButton
                    label="详情"
                    variant="glass"
                    size="lg"
                    icon={<Info aria-hidden="true" strokeWidth={1.75} />}
                  />
                </Tooltip>
                <Tooltip content="Agent" shortcut="⌘J">
                  <IconButton label="Agent" variant="ghost" icon={<Sparkles aria-hidden="true" strokeWidth={1.75} />} />
                </Tooltip>
                <Button variant="primary" size="xl" className="min-w-[220px]">
                  <Sparkles aria-hidden="true" />
                  交给 Agent 整理
                </Button>
              </div>
            </GlassPanel>
          </Section>

          {/* 移动端悬浮玻璃底栏示例 */}
          <Section title="移动端悬浮玻璃胶囊底栏">
            <GlassPanel material="clear" radius="panel" className="p-5">
              <div className="mx-auto flex max-w-[393px] items-center gap-2.5">
                <nav
                  aria-label="移动端底栏示例"
                  className="kb-glass-chrome flex h-[62px] flex-1 items-center rounded-full p-1"
                >
                  {(
                    [
                      { id: 'home', label: '首页', icon: Home },
                      { id: 'inbox', label: '收集箱', icon: Inbox },
                      { id: 'agent', label: 'Agent', icon: Sparkles },
                    ] as const
                  ).map(item => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        className={`flex h-full flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full border-0 transition-colors duration-(--kb-dur-tab) ${
                          active ? 'bg-kb-well text-kb-amber' : 'bg-transparent text-kb-ink hover:bg-kb-hover'
                        }`}
                      >
                        <Icon aria-hidden="true" className="size-[22px]" strokeWidth={1.9} />
                        <span className="text-[10px] font-semibold leading-none">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
                <button
                  type="button"
                  aria-label={activeTab === 'inbox' ? '快速收集' : '全局搜索'}
                  onClick={() => setCommandOpen(true)}
                  className={
                    activeTab === 'inbox'
                      ? 'inline-flex size-[62px] shrink-0 cursor-pointer items-center justify-center rounded-full border-[0.5px] border-kb-rim-flat bg-kb-glow text-kb-on-glow shadow-[inset_0_0.5px_0_0_var(--kb-rim-top),var(--kb-shadow-glass-layer)] transition-transform duration-(--kb-dur-fast) hover:bg-kb-glow-hover active:scale-[0.97]'
                      : 'kb-glass-circle size-[62px] shrink-0 cursor-pointer transition-transform duration-(--kb-dur-fast) active:scale-[0.97]'
                  }
                >
                  {activeTab === 'inbox' ? (
                    <Plus aria-hidden="true" className="size-6" strokeWidth={2} />
                  ) : (
                    <Search aria-hidden="true" className="size-6" strokeWidth={2} />
                  )}
                </button>
              </div>
              <p className="m-0 mt-3 text-center text-[12px] text-kb-ink-2">
                点击切换底栏标签：在「收集箱」下独立圆钮切换为唯一 Glow + 按钮（深墨图标）
              </p>
            </GlassPanel>
          </Section>

          {/* 表单与选择器 */}
          <Section title="表单与选择器">
            <GlassPanel radius="panel" className="space-y-5 p-5">
              <div className="grid min-w-0 gap-4 sm:grid-cols-3">
                <label className="grid min-w-0 gap-1.5 text-[13px] font-medium text-kb-ink">
                  普通输入（胶囊）
                  <Input defaultValue="页面标题" />
                </label>
                <label className="grid min-w-0 gap-1.5 text-[13px] font-medium text-kb-ink">
                  占位提示
                  <Input placeholder="搜索或输入名称…" />
                </label>
                <label className="grid min-w-0 gap-1.5 text-[13px] font-medium text-kb-ink">
                  校验失败
                  <Input aria-invalid="true" aria-describedby="gallery-invalid" defaultValue="标题过长" />
                  <span id="gallery-invalid" className="text-[12px] font-normal text-kb-danger">
                    请缩短标题
                  </span>
                </label>
                <label className="grid min-w-0 gap-1.5 text-[13px] font-medium text-kb-ink sm:col-span-2">
                  多行输入（24px Tile 圆角）
                  <Textarea placeholder="写下你的想法…" />
                </label>
                <div className="grid min-w-0 content-start gap-3">
                  <div className="grid min-w-0 gap-1.5">
                    <label htmlFor="gallery-select" className="text-[13px] font-medium text-kb-ink">
                      页面位置
                    </label>
                    <Select defaultValue="knowledge">
                      <SelectTrigger id="gallery-select" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="knowledge">知识库</SelectItem>
                        <SelectItem value="inbox">收集箱</SelectItem>
                        <SelectItem value="archive">归档</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid min-w-0 gap-1.5">
                    <label htmlFor="gallery-combobox" className="text-[13px] font-medium text-kb-ink">
                      关联页面
                    </label>
                    <Combobox
                      id="gallery-combobox"
                      aria-label="关联页面"
                      value={targetPage}
                      onValueChange={setTargetPage}
                    >
                      <option value="writing-philosophy">产品思考 / 写作工具的材质哲学</option>
                      <option value="calm-software">产品思考 / 平静软件设计</option>
                      <option value="reading-list">读书摘录 / 2026 年度阅读清单</option>
                    </Combobox>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-[13px]">
                  <Checkbox defaultChecked />
                  选中卡片（Ink 多选）
                </label>
                <label className="inline-flex items-center gap-2 text-[13px]">
                  <Switch defaultChecked />
                  自动保存（Amber）
                </label>
                <Segmented
                  aria-label="正文宽度"
                  value={width}
                  onValueChange={setWidth}
                  options={[
                    { value: 'narrow', label: '窄' },
                    { value: 'standard', label: '标准' },
                    { value: 'wide', label: '宽' },
                  ]}
                />
                <Badge>标签</Badge>
                <Badge tone="primary">待审阅</Badge>
                <Badge tone="warning">未保存</Badge>
                <Badge tone="danger">失败</Badge>
                <Badge tone="success">已保存</Badge>
                <Kbd>⌘K</Kbd>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Tabs defaultValue="outline" aria-label="详情标签">
                  <TabsList variant="underline">
                    <TabsTrigger value="outline">目录</TabsTrigger>
                    <TabsTrigger value="references">引用</TabsTrigger>
                  </TabsList>
                  <TabsContent value="outline" className="text-[13px] text-kb-ink-2">
                    页面目录显示在这里（琥珀下划线指示）。
                  </TabsContent>
                  <TabsContent value="references" className="text-[13px] text-kb-ink-2">
                    页面引用显示在这里。
                  </TabsContent>
                </Tabs>
                <Tabs defaultValue="preview" aria-label="视图切换">
                  <TabsList variant="pill">
                    <TabsTrigger value="preview">HTML 预览</TabsTrigger>
                    <TabsTrigger value="source">源码</TabsTrigger>
                  </TabsList>
                  <TabsContent value="preview" className="text-[13px] text-kb-ink-2">
                    产物实时预览视图（胶囊凹槽滑块）。
                  </TabsContent>
                  <TabsContent value="source" className="text-[13px] text-kb-ink-2">
                    只读源码视图。
                  </TabsContent>
                </Tabs>
              </div>
            </GlassPanel>
          </Section>

          {/* 浮层与交互 */}
          <Section title="玻璃浮层与弹窗">
            <GlassPanel radius="panel" className="space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-3">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button>打开菜单</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem shortcut="⌘R">重命名</DropdownMenuItem>
                    <DropdownMenuItem>移动到…</DropdownMenuItem>
                    <DropdownMenuItem shortcut="⌘L">复制链接</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem tone="danger">移到回收站</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button>打开弹出层</Button>
                  </PopoverTrigger>
                  <PopoverContent className="p-4">
                    <p className="m-0 font-semibold text-kb-ink">页面信息</p>
                    <p className="mb-0 mt-1 text-kb-ink-2">26px 磨砂玻璃浮层与轻量操作。</p>
                  </PopoverContent>
                </Popover>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button>打开历史版本</Button>
                  </DialogTrigger>
                  <DialogContent size="xl">
                    <DialogTitle>历史版本</DialogTitle>
                    <DialogDescription>
                      28px 实感纸面弹窗示例，不施加容器级 backdrop-filter 以保障嵌套定位。
                    </DialogDescription>
                    <p className="m-0">历史版本内容显示在这里。</p>
                  </DialogContent>
                </Dialog>
                <Sheet>
                  <SheetTrigger asChild>
                    <Button>打开侧边抽屉</Button>
                  </SheetTrigger>
                  <SheetContent side="right">
                    <SheetTitle>页面详情</SheetTitle>
                    <SheetDescription>28px 左侧圆角悬浮玻璃抽屉。</SheetDescription>
                    <p className="m-0">目录、引用与页面属性。</p>
                  </SheetContent>
                </Sheet>
                <Sheet>
                  <SheetTrigger asChild>
                    <Button>打开底部 Sheet</Button>
                  </SheetTrigger>
                  <SheetContent side="bottom">
                    <SheetTitle>快速操作</SheetTitle>
                    <SheetDescription>28px 顶部圆角玻璃 Sheet，顶部居中 36×5px 拖拽条。</SheetDescription>
                    <Button variant="primary" size="xl" className="w-full">
                      确认提交
                    </Button>
                  </SheetContent>
                </Sheet>
                <Button
                  onClick={() => notify({ topic: 'design-system-demo', tone: 'success', message: '已移到回收站' })}
                >
                  显示提示条
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    notify({ topic: 'design-system-error', tone: 'error', message: '保存未确认，请稍后重试' })
                  }
                >
                  显示错误提示
                </Button>
                <Tooltip content="悬浮提示胶囊" shortcut="⌘K">
                  <Button variant="ghost">悬停查看提示</Button>
                </Tooltip>
                <Button onClick={() => setCommandOpen(true)}>打开命令面板</Button>
              </div>

              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <div
                    tabIndex={0}
                    aria-label="示例卡片，可打开上下文菜单"
                    className="w-full max-w-[300px] rounded-kb-tile bg-kb-well/75 p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring"
                  >
                    <div className="text-[15px] font-semibold text-kb-ink">右键示例瓦片 · 24px 圆角</div>
                    <p className="mb-0 mt-1 text-[13px] text-kb-ink-2">右键或按菜单键打开 26px 磨砂玻璃菜单</p>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem shortcut="⌘R">重命名</ContextMenuItem>
                  <ContextMenuItem>移动到…</ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem tone="danger">移到回收站</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>

              <CommandDialog
                open={commandOpen}
                onOpenChange={setCommandOpen}
                title="搜索或执行命令"
                footer="↑↓ 选择 · Enter 打开 · Esc 关闭"
              >
                <CommandInput placeholder="搜索页面或命令…" />
                <CommandList>
                  <CommandEmpty>没有找到结果</CommandEmpty>
                  <CommandGroup heading="页面">
                    <CommandItem hint="知识库 / 写作" onSelect={() => setCommandOpen(false)}>
                      写作笔记
                    </CommandItem>
                    <CommandItem hint="知识库 / 阅读" onSelect={() => setCommandOpen(false)}>
                      阅读清单
                    </CommandItem>
                    <CommandItem hint="知识库 / 灵感" onSelect={() => setCommandOpen(false)}>
                      灵感收集
                    </CommandItem>
                  </CommandGroup>
                  <CommandSeparator />
                  <CommandGroup heading="命令">
                    <CommandItem shortcut="⌘N" onSelect={() => setCommandOpen(false)}>
                      新建页面
                    </CommandItem>
                    <CommandItem shortcut="⌘," onSelect={() => setCommandOpen(false)}>
                      打开设置
                    </CommandItem>
                  </CommandGroup>
                </CommandList>
              </CommandDialog>
            </GlassPanel>
          </Section>

          {/* 字体与排版 */}
          <Section title="排版刻度（系统字体 Chrome + 可选衬线正文）">
            <GlassPanel material="reading" radius="hero" className="space-y-2.5 p-5">
              <Figure size="panel" value="64" unit="pt · 面板主数字 500" />
              <div className="text-[34px] font-bold leading-tight text-kb-ink">大标题 34 / 700 · 系统字体</div>
              <div className="text-[20px] font-semibold text-kb-ink">结论句 Statement 20 / 600</div>
              <div className="text-[17px] font-normal text-kb-ink">列表行标题 Row Title 17 / 400 · 当前行 600</div>
              <div className="text-[15px] text-kb-ink-2">
                副行与说明 Sub-line 15 / 400 · 等宽数字 <span className="kb-tabular text-kb-ink">2026-12-05 11:42</span>
              </div>
              <div className="pt-2 border-t-[0.5px] border-kb-hairline font-kb-serif text-[17px] leading-[1.8] text-kb-ink">
                长文可选衬线正文（仅文档阅读与写作纸面生效，UI Chrome 严禁使用衬线）。
              </div>
            </GlassPanel>
          </Section>

          {/* 颜色 Token */}
          <Section title="Native 原子色 Token">
            <GlassPanel radius="panel" className="space-y-5 p-5">
              <div className="flex flex-wrap gap-3">
                {nativeColors.map(color => (
                  <div key={color} className="w-[104px]">
                    <div
                      className="mb-1.5 h-10 rounded-kb-ribbon border-[0.5px] border-kb-hairline"
                      style={{ background: `var(--kb-${color})` }}
                    />
                    <span className="block break-words font-kb-mono text-[11px] text-kb-ink-2">--kb-{color}</span>
                  </div>
                ))}
              </div>
              <div className="border-t-[0.5px] border-kb-hairline pt-4">
                <div className="mb-3 text-[13px] font-semibold text-kb-ink-2">兼容语义映射 Token</div>
                <div className="flex flex-wrap gap-3">
                  {compatColors.map(color => (
                    <div key={color} className="w-[104px]">
                      <div
                        className="mb-1.5 h-9 rounded-kb-ribbon border-[0.5px] border-kb-hairline"
                        style={{ background: `var(--kb-${color})` }}
                      />
                      <span className="block break-words font-kb-mono text-[11px] text-kb-ink-2">--kb-{color}</span>
                    </div>
                  ))}
                </div>
              </div>
            </GlassPanel>
          </Section>

          {/* 执行轨迹与思维链 */}
          <Section title="执行轨迹与思维链">
            <GlassPanel radius="panel" className="p-5">
              <div className="cuelark-agent">
                <ChainOfThought defaultOpen title="执行记录">
                  <Reasoning>对照阅读材料与收集条目的引用。</Reasoning>
                  <ol className="m-0 mt-3 list-none p-0">
                    <ChainOfThoughtStep icon={<FileText aria-hidden />} status="complete" label="读取材料">
                      写作工具的材质哲学
                    </ChainOfThoughtStep>
                    <ChainOfThoughtStep icon={<Search aria-hidden />} status="active" label="搜索知识库" />
                  </ol>
                </ChainOfThought>
              </div>
            </GlassPanel>
          </Section>
        </main>
      </div>
    </TooltipProvider>
  );
}
