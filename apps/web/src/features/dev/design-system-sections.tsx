import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Figure } from '@dontskb/ui/kit/figure';
import { GlassPanel } from '@dontskb/ui/kit/glass-panel';
import { ListPanel, ListRow, SingleRowPanel, Stamps, StatTile } from '@dontskb/ui/kit/list-row';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { BookOpen, FileText, Inbox, Info, Search, Sparkles, Star } from 'lucide-react';
import type { ReactNode } from 'react';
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

export function DesignSystemSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="m-0 pl-1 text-[15px] font-semibold text-kb-ink-2">{title}</h2>
      {children}
    </section>
  );
}

export function DesignSystemHeroSection() {
  return (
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
              <circle cx="12" cy="82" r="4" fill="var(--kb-canvas)" stroke="var(--kb-hairline)" strokeWidth="1.5" />
              <circle cx="308" cy="82" r="4" fill="var(--kb-canvas)" stroke="var(--kb-hairline)" strokeWidth="1.5" />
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
            onClick={() => notify({ topic: 'design-system-demo', tone: 'success', message: '已准备整理 3 条收集' })}
          />
        </div>
      </div>
    </section>
  );
}

export function DesignSystemMaterialsSection() {
  return (
    <DesignSystemSection title="四级材质与列表面板">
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
            <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.72 / 0.68 · 24px 模糊 · 顶光白边</p>
          </GlassPanel>
          <GlassPanel material="clear" radius="tile" className="p-4">
            <div className="text-[13px] font-semibold text-kb-ink-2">kb-glass-clear</div>
            <div className="mt-1 text-[15px] font-semibold text-kb-ink">清透大气玻璃</div>
            <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.50 / 0.46 · Scenic 首张卡片</p>
          </GlassPanel>
          <GlassPanel material="chrome" radius="tile" className="p-4">
            <div className="text-[13px] font-semibold text-kb-ink-2">kb-glass-chrome</div>
            <div className="mt-1 text-[15px] font-semibold text-kb-ink">高可读 Chrome</div>
            <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.82 / 0.88 · 26px · 底栏与菜单</p>
          </GlassPanel>
          <GlassPanel material="reading" radius="hero" className="p-4">
            <div className="text-[13px] font-semibold text-kb-ink-2">kb-reading-sheet</div>
            <div className="mt-1 text-[15px] font-semibold text-kb-ink">方案 A 实感纸面</div>
            <p className="m-0 mt-1 text-[12px] text-kb-ink-2">0.92 暖白 / 0.96 石墨色 · 零模糊干扰</p>
          </GlassPanel>
        </div>
      </div>
    </DesignSystemSection>
  );
}

export function DesignSystemButtonsSection() {
  return (
    <DesignSystemSection title="按钮与胶囊 Chrome">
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
            <IconButton label="收藏" variant="glass" size="lg" icon={<Star aria-hidden="true" strokeWidth={1.75} />} />
          </Tooltip>
          <Tooltip content="详情" shortcut="⌘⇧I">
            <IconButton label="详情" variant="glass" size="lg" icon={<Info aria-hidden="true" strokeWidth={1.75} />} />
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
    </DesignSystemSection>
  );
}

export function DesignSystemTypographyAndTokensSections() {
  return (
    <>
      <DesignSystemSection title="排版刻度（系统字体 Chrome + 可选衬线正文）">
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
      </DesignSystemSection>

      <DesignSystemSection title="Native 原子色 Token">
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
      </DesignSystemSection>

      <DesignSystemSection title="执行轨迹与思维链">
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
      </DesignSystemSection>
    </>
  );
}
