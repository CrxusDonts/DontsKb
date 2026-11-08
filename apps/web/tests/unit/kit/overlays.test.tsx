import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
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

  it('shows tooltip content with its shortcut on focus', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="打开 Agent" shortcut="⌘J">
          <Button>Agent</Button>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('打开 Agent');
    expect(screen.getAllByText('⌘J').length).toBeGreaterThan(0);
  });
});
