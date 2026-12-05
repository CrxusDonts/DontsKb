import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

describe('kit overlays', () => {
  it('opens a menu from the keyboard, shows shortcuts and returns focus', async () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>更多</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem shortcut="⌘R" onSelect={onSelect}>
            重命名
          </DropdownMenuItem>
          <DropdownMenuItem tone="danger">移到回收站</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const trigger = screen.getByRole('button', { name: '更多' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(menu.className).toContain('kb-glass-chrome');
    expect(menu.className).toContain('rounded-kb-panel');
    expect(screen.getByText('⌘R')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /移到回收站/ }).className).toContain('text-kb-danger');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('requires a title on dialogs and closes with Escape', async () => {
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>打开历史</Button>
        </DialogTrigger>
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
    expect(dialog.className).toContain('kb-reading-sheet');
    expect(dialog.className).toContain('rounded-kb-hero-panel');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('shows tooltip content with its shortcut on focus using Native float pill surface', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="打开 Agent" shortcut="⌘J">
          <Button>Agent</Button>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('打开 Agent');
    expect(tooltip.closest('[data-slot="tooltip-content"]')?.className).toContain('bg-kb-float-bg');
    expect(tooltip.closest('[data-slot="tooltip-content"]')?.className).toContain('rounded-full');
    expect(screen.getAllByText('⌘J').length).toBeGreaterThan(0);
  });

  it('uses Native frosted glass surface and 26px radius on popover', async () => {
    render(
      <>
        <Popover>
          <PopoverTrigger asChild>
            <Button>详情</Button>
          </PopoverTrigger>
          <PopoverContent>页面属性</PopoverContent>
        </Popover>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: '详情' }));
    const popover = document.querySelector('[data-slot="popover-content"]')!;
    expect(popover.className).toContain('kb-glass-chrome');
    expect(popover.className).toContain('rounded-kb-panel');
  });
});
