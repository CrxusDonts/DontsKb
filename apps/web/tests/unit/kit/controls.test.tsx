import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

describe('kit controls', () => {
  it('renders a non-submitting primary button', async () => {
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

  it('renders badge tones with text', () => {
    render(<Badge tone="warning">未保存</Badge>);
    expect(screen.getByText('未保存').className).toContain('bg-kb-warning-tint');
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

  it('uses Warm Editorial hairline surfaces and radii on buttons, badges and segmented controls', () => {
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
    expect(secondary.className).toContain('rounded-kb-control');
    expect(secondary.className).toContain('border-kb-line');
    expect(secondary.className).toContain('bg-kb-surface');
    expect(secondary.className).not.toContain('rounded-full');

    const badge = screen.getByText('待审阅');
    expect(badge.className).toContain('rounded-kb-menu-item');
    expect(badge.className).toContain('bg-kb-tint');

    const segmented = screen.getByRole('radiogroup', { name: '格式' });
    expect(segmented.className).toContain('rounded-kb-control');
    expect(segmented.className).toContain('bg-kb-sidebar');
  });
});
