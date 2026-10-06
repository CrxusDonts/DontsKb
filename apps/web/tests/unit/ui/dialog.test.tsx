import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { Dialog } from '../../../src/ui/dialog';
import { Select } from '../../../src/ui/select';

it('keeps nested Escape inside the selection and restores the launcher after dialog close', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  function Example() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>打开</button>
        <Dialog open={open} onOpenChange={setOpen} aria-label="整理">
          <Select aria-label="来源" value="" onValueChange={vi.fn()}>
            <option value="">全部</option>
            <option value="web">网页</option>
          </Select>
          <button onClick={() => setOpen(false)}>完成</button>
        </Dialog>
      </>
    );
  }
  render(<Example />);
  const launcher = screen.getByRole('button', { name: '打开' });
  launcher.focus();
  fireEvent.click(launcher);
  const select = screen.getByRole('combobox', { name: '来源' });
  fireEvent.click(select);
  fireEvent.keyDown(await screen.findByRole('option', { name: '网页' }), { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: '整理' })).toHaveAttribute('open');
  expect(select).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '完成' }));
  await waitFor(() => expect(launcher).toHaveFocus());
});
