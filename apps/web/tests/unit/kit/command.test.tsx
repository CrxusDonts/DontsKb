import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@dontskb/ui/kit/command';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dontskb/ui/kit/tabs';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterAll(() => vi.unstubAllGlobals());

describe('kit command and tabs', () => {
  it('focuses the search input and returns focus to the opener on Escape', async () => {
    function ControlledCommand() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            打开命令面板
          </button>
          <CommandDialog open={open} onOpenChange={setOpen} title="搜索或执行命令" footer="使用方向键切换">
            <CommandInput placeholder="搜索页面、卡片或命令" />
            <CommandList>
              <CommandItem>新建页面</CommandItem>
            </CommandList>
          </CommandDialog>
        </>
      );
    }
    render(<ControlledCommand />);
    const opener = screen.getByRole('button', { name: '打开命令面板' });
    await userEvent.click(opener);
    expect(screen.getByRole('combobox', { name: '搜索或执行命令' })).toHaveFocus();
    expect(screen.getByText('使用方向键切换')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('filters items, moves with arrows and selects with Enter', async () => {
    const onSelect = vi.fn();
    render(
      <CommandDialog open onOpenChange={() => undefined} title="搜索或执行命令">
        <CommandInput placeholder="搜索页面、卡片或命令" />
        <CommandList>
          <CommandEmpty>没有找到结果</CommandEmpty>
          <CommandGroup heading="页面">
            <CommandItem hint="读书笔记" onSelect={() => onSelect('a')}>
              思考，快与慢
            </CommandItem>
            <CommandItem onSelect={() => onSelect('b')}>周报</CommandItem>
          </CommandGroup>
          <CommandGroup heading="命令">
            <CommandItem shortcut="⌘N" onSelect={() => onSelect('new')}>
              新建页面
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>,
    );
    expect(screen.getByRole('dialog', { name: '搜索或执行命令' })).toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: '搜索结果' })).toBeInTheDocument();
    expect(screen.getByText('读书笔记')).toBeInTheDocument();
    expect(screen.getByText('⌘N')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenLastCalledWith('b');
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
        <TabsList aria-label="页面详情">
          <TabsTrigger value="outline">目录</TabsTrigger>
          <TabsTrigger value="refs">引用</TabsTrigger>
        </TabsList>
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
