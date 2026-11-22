import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
  ChainOfThoughtSteps,
  ChainOfThoughtTrigger,
  ReasoningBlock,
} from '@dontskb/ui/kit/chain-of-thought';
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
import { Input } from '@dontskb/ui/kit/input';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@dontskb/ui/kit/sheet';
import { Switch } from '@dontskb/ui/kit/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { FileText, Info, Search, Sparkles, Star } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import { applyTheme } from '../../app/theme';
import { NotificationViewport, notify } from '../../ui/notifications';

const colors = [
  'paper',
  'sidebar',
  'panel',
  'surface',
  'subtle',
  'shell-from',
  'shell-to',
  'fg',
  'fg-muted',
  'fg-faint',
  'primary',
  'primary-hover',
  'on-primary',
  'tint',
  'tint-fg',
  'line',
  'line-strong',
  'control',
  'ring',
  'overlay',
  'float-bg',
  'float-fg',
  'code-bg',
  'code-fg',
  'code-head',
  'code-muted',
  'danger',
  'danger-tint',
  'warning',
  'warning-tint',
  'success',
  'success-tint',
] as const;
const variants = [
  { value: 'primary', label: '主要按钮' },
  { value: 'secondary', label: '次要按钮' },
  { value: 'ghost', label: '文字按钮' },
  { value: 'danger', label: '危险按钮' },
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="m-0 mb-3 text-[12px] font-semibold text-kb-fg-muted">{title}</h2>
      {children}
    </section>
  );
}

export function DesignSystemPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light',
  );
  const [width, setWidth] = useState<'narrow' | 'standard' | 'wide'>('standard');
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
      <main className="min-h-dvh bg-kb-paper p-4 font-kb-ui text-[13px] text-kb-fg sm:p-6">
        <div className="mx-auto max-w-[980px] space-y-8 rounded-kb-surface border border-kb-line bg-kb-surface p-6 shadow-kb-surface">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-kb-line pb-4">
            <div className="space-y-1">
              <h1 className="m-0 font-kb-serif text-[22px] font-semibold tracking-[-0.015em]">设计系统</h1>
              <p className="m-0 text-[12px] text-kb-fg-muted">
                温润纸感与赤陶墨（Warm Editorial）· Token 与基础组件画廊
              </p>
            </div>
            <Segmented
              aria-label="主题"
              value={theme}
              onValueChange={setTheme}
              options={[
                { value: 'light', label: '浅色' },
                { value: 'dark', label: '暗色' },
              ]}
            />
          </header>

          <Section title="颜色">
            <div className="flex flex-wrap gap-3.5">
              {colors.map(color => (
                <div key={color} className="w-[96px]">
                  <div
                    className="mb-1 h-[44px] rounded-kb-control border border-kb-line"
                    style={{ background: `var(--kb-${color})` }}
                  />
                  <span className="block break-words font-kb-mono text-[11px] text-kb-fg-muted">--kb-{color}</span>
                </div>
              ))}
            </div>
          </Section>

          <Section title="字体">
            <div className="space-y-1.5">
              <div className="font-kb-serif text-[30px] font-semibold tracking-[-0.015em]">衬线标题 30 / 600</div>
              <div className="text-[28px] font-[650] tracking-[-0.01em]">文章标题 28 / 650</div>
              <div className="text-[17px] font-semibold tracking-[-0.01em]">面板标题 17 / 600</div>
              <div className="text-[16px] leading-[1.8]">正文 16 / 行高 1.8，中文优先苹方，英文 Inter。</div>
              <div>界面文字 13 / 400</div>
              <div className="font-kb-mono text-[12px] text-kb-fg-muted">
                等宽信息 12 · JetBrains Mono / tabular-nums
              </div>
            </div>
          </Section>

          <Section title="按钮">
            <div className="space-y-3">
              {(['sm', 'md', 'lg'] as const).map(size => (
                <div key={size} className="flex flex-wrap items-center gap-3.5">
                  {variants.map(({ value, label }) => (
                    <Button key={value} variant={value} size={size}>
                      {label}
                    </Button>
                  ))}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3.5">
                {variants.map(({ value, label }) => (
                  <Button key={value} variant={value} disabled>
                    {label} · 禁用
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3.5">
                <Tooltip content="收藏">
                  <IconButton label="收藏" icon={<Star aria-hidden="true" strokeWidth={1.75} />} />
                </Tooltip>
                <Tooltip content="详情" shortcut="⌘⇧I">
                  <IconButton label="详情" icon={<Info aria-hidden="true" strokeWidth={1.75} />} />
                </Tooltip>
                <Tooltip content="Agent" shortcut="⌘J">
                  <IconButton label="Agent" icon={<Sparkles aria-hidden="true" strokeWidth={1.75} />} />
                </Tooltip>
              </div>
            </div>
          </Section>

          <Section title="表单与选择器">
            <div className="grid min-w-0 gap-3.5 sm:grid-cols-3">
              <label className="grid min-w-0 gap-1.5">
                普通输入
                <Input defaultValue="页面标题" />
              </label>
              <label className="grid min-w-0 gap-1.5">
                占位提示
                <Input placeholder="输入框 · 8px 圆角" />
              </label>
              <label className="grid min-w-0 gap-1.5">
                校验失败
                <Input aria-invalid="true" aria-describedby="gallery-invalid" defaultValue="标题过长" />
                <span id="gallery-invalid" className="text-[12px] text-kb-danger">
                  请缩短标题
                </span>
              </label>
              <label className="grid min-w-0 gap-1.5 sm:col-span-2">
                多行输入
                <Textarea placeholder="写下你的想法…" />
              </label>
              <div className="grid min-w-0 content-start gap-3">
                <div className="grid min-w-0 gap-1.5">
                  <label htmlFor="gallery-select">页面位置</label>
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
                  <label htmlFor="gallery-combobox">关联页面</label>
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
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2">
                <Checkbox defaultChecked />
                选中卡片
              </label>
              <label className="inline-flex items-center gap-2">
                <Switch defaultChecked />
                自动保存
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
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Tabs defaultValue="outline" aria-label="详情标签">
                <TabsList variant="underline">
                  <TabsTrigger value="outline">目录</TabsTrigger>
                  <TabsTrigger value="references">引用</TabsTrigger>
                </TabsList>
                <TabsContent value="outline" className="text-[12px] text-kb-fg-muted">
                  页面目录显示在这里。
                </TabsContent>
                <TabsContent value="references" className="text-[12px] text-kb-fg-muted">
                  页面引用显示在这里。
                </TabsContent>
              </Tabs>
              <Tabs defaultValue="preview" aria-label="视图切换">
                <TabsList variant="pill">
                  <TabsTrigger value="preview">HTML 预览</TabsTrigger>
                  <TabsTrigger value="source">源码</TabsTrigger>
                </TabsList>
                <TabsContent value="preview" className="text-[12px] text-kb-fg-muted">
                  产物实时预览视图。
                </TabsContent>
                <TabsContent value="source" className="text-[12px] text-kb-fg-muted">
                  只读源码视图。
                </TabsContent>
              </Tabs>
            </div>
          </Section>

          <Section title="浮层">
            <div className="flex flex-wrap items-center gap-3.5">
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
                  <p className="m-0 font-semibold">页面信息</p>
                  <p className="mb-0 text-kb-fg-muted">补充说明与轻量操作。</p>
                </PopoverContent>
              </Popover>
              <Dialog>
                <DialogTrigger asChild>
                  <Button>打开历史版本</Button>
                </DialogTrigger>
                <DialogContent size="xl">
                  <DialogTitle>历史版本</DialogTitle>
                  <DialogDescription>对话框示例，用于审阅历史内容。</DialogDescription>
                  <p className="m-0">历史版本内容显示在这里。</p>
                </DialogContent>
              </Dialog>
              <Sheet>
                <SheetTrigger asChild>
                  <Button>打开侧边抽屉</Button>
                </SheetTrigger>
                <SheetContent side="right">
                  <SheetTitle>页面详情</SheetTitle>
                  <SheetDescription>右侧抽屉示例。</SheetDescription>
                  <p className="m-0">目录、引用与页面属性。</p>
                </SheetContent>
              </Sheet>
              <Button onClick={() => notify({ topic: 'design-system-demo', tone: 'success', message: '已移到回收站' })}>
                显示提示条
              </Button>
              <Button onClick={() => setCommandOpen(true)}>打开命令面板</Button>
            </div>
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
          </Section>

          <Section title="执行轨迹与思维链">
            <ChainOfThought defaultOpen>
              <ChainOfThoughtTrigger icon={<Sparkles aria-hidden="true" />}>
                已执行 2 步 · 读取 1 篇材料 · 1.2s
              </ChainOfThoughtTrigger>
              <ChainOfThoughtContent>
                <div className="space-y-2.5">
                  <ReasoningBlock>正在对照《写作工具的材质哲学》与收集箱引用，收敛段落节奏。</ReasoningBlock>
                  <ChainOfThoughtSteps>
                    <ChainOfThoughtStep
                      icon={<FileText aria-hidden="true" />}
                      label="read_document"
                      description="《写作工具的材质哲学》"
                      meta={<span className="font-kb-mono text-[11px] text-kb-fg-faint">0.4s</span>}
                    />
                    <ChainOfThoughtStep
                      icon={<Search aria-hidden="true" />}
                      status="active"
                      isLast
                      label="search_captures"
                      description="原则 边界"
                      meta={<span className="font-kb-mono text-[11px] text-kb-primary">执行中</span>}
                    />
                  </ChainOfThoughtSteps>
                </div>
              </ChainOfThoughtContent>
            </ChainOfThought>
          </Section>

          <Section title="卡片">
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div
                  tabIndex={0}
                  aria-label="示例卡片，可打开上下文菜单"
                  className="w-full max-w-[280px] rounded-kb-card border border-kb-line bg-kb-surface p-4 shadow-kb-card outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring"
                >
                  <b>卡片 · 8px 圆角</b>
                  <p className="mb-0 mt-1 text-[12px] text-kb-fg-muted">收集卡片、列表项、设置分组</p>
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem shortcut="⌘R">重命名</ContextMenuItem>
                <ContextMenuItem>移动到…</ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem tone="danger">移到回收站</ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </Section>
        </div>
      </main>
      <NotificationViewport />
    </TooltipProvider>
  );
}
