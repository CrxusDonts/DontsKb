import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@dontskb/ui/kit/dialog';
import { ChoiceSelect as Select } from '../../../tests/support/choice-select';
import userEvent from '@testing-library/user-event';

it('keeps nested Escape inside the selection and restores the launcher after dialog close', async () => {
  function Example() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <button>打开</button>
          </DialogTrigger>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>整理</DialogTitle>
            <Select aria-label="来源" value="" onValueChange={vi.fn()}>
              <option value="">全部</option>
              <option value="web">网页</option>
            </Select>
            <button onClick={() => setOpen(false)}>完成</button>
          </DialogContent>
        </Dialog>
      </>
    );
  }
  render(<Example />);
  const launcher = screen.getByRole('button', { name: '打开' });
  launcher.focus();
  fireEvent.click(launcher);
  const select = screen.getByRole('combobox', { name: '来源' });
  await userEvent.click(select);
  fireEvent.keyDown(await screen.findByRole('option', { name: '网页' }), { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: '整理' })).toBeVisible();
  await waitFor(() => expect(select).toHaveFocus());
  fireEvent.click(screen.getByRole('button', { name: '完成' }));
  await waitFor(() => expect(launcher).toHaveFocus());
});
