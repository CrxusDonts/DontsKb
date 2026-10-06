import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MenuItem, MenuSurface } from '../../../src/ui/menu';

it('skips disabled menu commands and leaves composing keys untouched', () => {
  render(
    <MenuSurface aria-label="整理操作">
      <MenuItem>关联</MenuItem>
      <MenuItem disabled>暂不可用</MenuItem>
      <MenuItem>归档</MenuItem>
    </MenuSurface>,
  );
  const first = screen.getByRole('menuitem', { name: '关联' });
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown', isComposing: true });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(screen.getByRole('menuitem', { name: '归档' })).toHaveFocus();
});
