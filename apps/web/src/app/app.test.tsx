import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { DocumentWorkspace } from './app';

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: vi.fn().mockImplementation((media: string) => ({
    matches: false,
    media,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

it('mounts the interactive document editor in the workspace writing slot', async () => {
  const user = userEvent.setup();
  render(<DocumentWorkspace />);

  const editor = screen.getByRole('textbox', { name: 'Document editor' });
  await user.click(editor);
  await user.keyboard('/');

  expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeVisible();
});
