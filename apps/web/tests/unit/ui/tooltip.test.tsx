import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Tooltip } from '../../../src/ui/tooltip';

it('describes a focused trigger and closes on Escape without changing activation', async () => {
  const open = vi.fn();
  render(
    <Tooltip content="完整页面路径" delay={0}>
      <button type="button" onClick={open}>
        页面
      </button>
    </Tooltip>,
  );
  const trigger = screen.getByRole('button', { name: '页面' });
  fireEvent.focus(trigger);
  const tooltip = await screen.findByRole('tooltip');
  expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  fireEvent.click(trigger);
  expect(open).toHaveBeenCalledTimes(1);
});

it('does not expose disabled descriptions', () => {
  render(
    <Tooltip content="不可显示" disabled>
      <button type="button">页面</button>
    </Tooltip>,
  );
  fireEvent.focus(screen.getByRole('button'));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

it('keeps a pending focus description when its opening predicate is refreshed', async () => {
  const { rerender } = render(
    <Tooltip content="完整页面路径" delay={30} shouldOpen={() => true}>
      <button type="button">页面</button>
    </Tooltip>,
  );
  fireEvent.focus(screen.getByRole('button'));
  rerender(
    <Tooltip content="完整页面路径" delay={30} shouldOpen={() => true}>
      <button type="button">页面</button>
    </Tooltip>,
  );
  expect(await screen.findByRole('tooltip')).toHaveTextContent('完整页面路径');
});
