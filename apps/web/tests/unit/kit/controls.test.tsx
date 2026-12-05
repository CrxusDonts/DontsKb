import { AtmosphereBackdrop } from '@dontskb/ui/kit/atmosphere';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Figure } from '@dontskb/ui/kit/figure';
import { GlassPanel } from '@dontskb/ui/kit/glass-panel';
import { Input } from '@dontskb/ui/kit/input';
import { ListPanel, ListRow, SingleRowPanel, Stamps, StatTile } from '@dontskb/ui/kit/list-row';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

describe('kit controls', () => {
  it('renders a non-submitting Glow capsule primary button with ink text', async () => {
    const onClick = vi.fn();
    render(
      <form
        onSubmit={() => {
          throw new Error('submitted');
        }}
      >
        <Button variant="primary" onClick={onClick}>
          新建页面
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: '新建页面' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button.className).toContain('bg-kb-glow');
    expect(button.className).toContain('text-kb-on-glow');
    expect(button.className).toContain('rounded-full');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('renders danger buttons with high-contrast danger solid tokens', () => {
    render(<Button variant="danger">删除文档</Button>);
    const button = screen.getByRole('button', { name: '删除文档' });
    expect(button.className).toContain('bg-kb-danger-solid');
    expect(button.className).toContain('text-kb-on-danger');
  });

  it('labels icon buttons for assistive tech and preserves coarse touch targets', () => {
    render(<IconButton label="打开 Agent" icon={<svg aria-hidden="true" />} />);
    const button = screen.getByRole('button', { name: '打开 Agent' });
    expect(button).toBeInTheDocument();
    expect(button.className).toContain('rounded-full');
    expect(button.className).toContain('pointer-coarse:min-h-11');
  });

  it('marks invalid inputs and uses 24px tile radius on textarea', () => {
    render(
      <>
        <Input aria-label="标题" aria-invalid="true" />
        <Textarea aria-label="备注" />
      </>,
    );
    const input = screen.getByRole('textbox', { name: '标题' });
    expect(input.className).toContain('aria-invalid:border-kb-danger');
    expect(input.className).toContain('rounded-full');
    const textarea = screen.getByRole('textbox', { name: '备注' });
    expect(textarea.className).toContain('rounded-kb-tile');
    expect(textarea.className).not.toContain('rounded-full');
  });

  it('allows frameless Input and Textarea overrides cleanly without leftover dark: background or border classes', () => {
    render(
      <>
        <Input aria-label="无框输入" className="border-0 bg-transparent focus-visible:bg-transparent" />
        <Textarea aria-label="无框标题" className="border-0 bg-transparent focus-visible:bg-transparent" />
      </>,
    );
    for (const field of [
      screen.getByRole('textbox', { name: '无框输入' }),
      screen.getByRole('textbox', { name: '无框标题' }),
    ]) {
      expect(field.className).toContain('bg-transparent');
      expect(field.className).toContain('focus-visible:bg-transparent');
      expect(field.className).toContain('border-0');
      expect(field.className).not.toMatch(/\bdark:(?:bg|border|focus-visible:bg)-/);
      expect(field.className).not.toContain('bg-kb-field-bg');
      expect(field.className).not.toContain('focus-visible:bg-kb-glass-solid');
    }
  });

  it('toggles switch and checkbox with the keyboard', async () => {
    function Harness() {
      const [on, setOn] = useState(false);
      const [checked, setChecked] = useState(false);
      return (
        <>
          <Switch aria-label="自动保存" checked={on} onCheckedChange={setOn} />
          <Checkbox aria-label="选中卡片" checked={checked} onCheckedChange={value => setChecked(value === true)} />
        </>
      );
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
      return (
        <Segmented
          aria-label="主题"
          value={value}
          onValueChange={setValue}
          options={[
            { value: 'light', label: '浅色' },
            { value: 'dark', label: '暗色' },
            { value: 'system', label: '跟随系统' },
          ]}
        />
      );
    }
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: '主题' });
    const system = screen.getByRole('radio', { name: '跟随系统' });
    expect(system).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(system);
    expect(system).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: '暗色' }));
    expect(screen.getByRole('radio', { name: '暗色' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getAllByRole('radio', { checked: true })).toHaveLength(1);
  });

  it('renders badge tones with capsule geometry', () => {
    render(<Badge tone="warning">未保存</Badge>);
    const badge = screen.getByText('未保存');
    expect(badge.className).toContain('bg-kb-warning-tint');
    expect(badge.className).toContain('rounded-full');
  });

  it('forwards native input and textarea props to form fields', async () => {
    render(
      <form aria-label="编辑">
        <Input aria-label="标题" name="title" defaultValue="标题" />
        <Textarea aria-label="正文" name="body" defaultValue="正文" aria-invalid="true" />
      </form>,
    );
    await userEvent.type(screen.getByRole('textbox', { name: '正文' }), '内容');
    const values = new FormData(screen.getByRole('form', { name: '编辑' }) as HTMLFormElement);
    expect(values.get('title')).toBe('标题');
    expect(values.get('body')).toBe('正文内容');
    expect(screen.getByRole('textbox', { name: '正文' })).toHaveAttribute('aria-invalid', 'true');
  });

  it('preserves link semantics with asChild', () => {
    render(
      <Button asChild>
        <a href="/inbox">收集箱</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: '收集箱' });
    expect(link).toHaveAttribute('href', '/inbox');
    expect(link).not.toHaveAttribute('type');
  });

  it('keeps disabled controls unchanged', async () => {
    render(
      <>
        <Button disabled>保存</Button>
        <Switch aria-label="自动保存" disabled />
        <Checkbox aria-label="选中卡片" disabled />
      </>,
    );
    const toggle = screen.getByRole('switch', { name: '自动保存' });
    const box = screen.getByRole('checkbox', { name: '选中卡片' });
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(toggle).toBeDisabled();
    expect(box).toBeDisabled();
    await userEvent.click(toggle);
    await userEvent.click(box);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(box).toHaveAttribute('aria-checked', 'false');
  });

  it('selects an option with the keyboard and returns focus to the trigger', async () => {
    function Harness() {
      const [value, setValue] = useState('light');
      return (
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger aria-label="主题">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="light">浅色</SelectItem>
            <SelectItem value="dark">暗色</SelectItem>
          </SelectContent>
        </Select>
      );
    }
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: '主题' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(trigger).toHaveTextContent('暗色');
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('uses Native glass capsules, well tracks, and amber semantic accents', () => {
    render(
      <>
        <Button variant="secondary">对比</Button>
        <Badge tone="primary">待审阅</Badge>
        <Segmented
          aria-label="格式"
          value="html"
          onValueChange={() => undefined}
          options={[
            { value: 'html', label: 'HTML' },
            { value: 'md', label: 'Markdown' },
          ]}
        />
      </>,
    );
    const secondary = screen.getByRole('button', { name: '对比' });
    expect(secondary.className).toContain('rounded-full');
    expect(secondary.className).toContain('kb-glass-chrome');
    expect(secondary.className).toContain('text-kb-ink');

    const badge = screen.getByText('待审阅');
    expect(badge.className).toContain('rounded-full');
    expect(badge.className).toContain('bg-kb-accent-soft');

    const segmented = screen.getByRole('radiogroup', { name: '格式' });
    expect(segmented.className).toContain('rounded-full');
    expect(segmented.className).toContain('bg-kb-well');
  });

  it('renders Native foundation primitives (AtmosphereBackdrop, GlassPanel, Figure, ListPanel/Row, StatTile, Stamps)', async () => {
    const onRowClick = vi.fn();
    render(
      <div>
        <AtmosphereBackdrop variant="scenic" fixed={false} />
        <GlassPanel material="clear" radius="hero">
          <Figure size="hero" value={14} unit="天" />
          <Stamps
            items={[
              { label: '本周字数', value: '6,420' },
              { label: '活跃文档', value: '8 篇' },
              { label: '待整理', value: '3 条' },
            ]}
          />
        </GlassPanel>
        <StatTile label="累计文档" value={48} unit="篇" note="本月新增" />
        <SingleRowPanel title="继续整理" subtitle="3 条待处理" onClick={onRowClick} />
        <ListPanel>
          <ListRow
            title="当前文档"
            subtitle="编辑中"
            trailing="1,280 字"
            state="current"
            chevron
            onClick={onRowClick}
          />
        </ListPanel>
      </div>,
    );
    const atmosphere = document.querySelector('[data-slot="atmosphere-backdrop"]')!;
    expect(atmosphere).toHaveAttribute('data-variant', 'scenic');
    expect(atmosphere.querySelector('.kb-atmosphere-disc')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="glass-panel"]')?.className).toContain('kb-glass-clear');
    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText('6,420')).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /当前文档/ }));
    expect(onRowClick).toHaveBeenCalledOnce();
  });
});
