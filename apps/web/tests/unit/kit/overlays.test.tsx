import { Button } from '@dontskb/ui/kit/button';
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
  ChainOfThoughtSteps,
  ChainOfThoughtTrigger,
  ReasoningBlock,
} from '@dontskb/ui/kit/chain-of-thought';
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
    expect(menu.className).toContain('kb-glass');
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
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('shows tooltip content with its shortcut on focus using Warm Editorial float surface', async () => {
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
    expect(screen.getAllByText('⌘J').length).toBeGreaterThan(0);
  });

  it('uses solid Warm Editorial surface on popover and expands chain-of-thought steps', async () => {
    render(
      <>
        <Popover>
          <PopoverTrigger asChild>
            <Button>详情</Button>
          </PopoverTrigger>
          <PopoverContent>页面属性</PopoverContent>
        </Popover>
        <ChainOfThought>
          <ChainOfThoughtTrigger>执行 1 步</ChainOfThoughtTrigger>
          <ChainOfThoughtContent>
            <ReasoningBlock>思考中</ReasoningBlock>
            <ChainOfThoughtSteps>
              <ChainOfThoughtStep label="read_document" description="笔记" isLast />
            </ChainOfThoughtSteps>
          </ChainOfThoughtContent>
        </ChainOfThought>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: '详情' }));
    const popover = document.querySelector('[data-slot="popover-content"]')!;
    expect(popover.className).toContain('bg-kb-surface');
    expect(popover.className).not.toContain('kb-glass');

    await userEvent.click(screen.getByRole('button', { name: '执行 1 步' }));
    expect(screen.getByText('read_document')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '思考过程' }));
    expect(screen.getByText('思考中')).toBeVisible();
  });
});
