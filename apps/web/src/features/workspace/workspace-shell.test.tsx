import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';

import { WorkspaceShell } from './workspace-shell';

function mockViewport(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockImplementation((media: string) => ({
      matches,
      media,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('keeps writing space central while both context panels can collapse', async () => {
  render(<WorkspaceShell editor={<div aria-label="Document editor" />} />);

  expect(screen.getByRole('navigation', { name: 'Pages' })).toBeVisible();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
  expect(screen.getByRole('complementary', { name: 'Page context' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: 'Collapse pages' }));
  await userEvent.click(screen.getByRole('button', { name: 'Collapse page context' }));

  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
});

it('keeps narrow overlays mutually exclusive and preserves the editor after closure', async () => {
  mockViewport(true);
  const user = userEvent.setup();

  render(<WorkspaceShell editor={<div aria-label="Document editor" />} />);

  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Expand pages' }));
  expect(screen.getByRole('navigation', { name: 'Pages' })).toBeVisible();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Expand page context' }));
  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Page context' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Collapse page context' }));
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
});

it('shows the current document and save status without adding dashboard chrome', () => {
  render(
    <WorkspaceShell
      editor={<div aria-label="Document editor" />}
      documentTitle="Recovered notes"
      saveStatus="offline"
    />,
  );

  expect(screen.getByRole('heading', { name: 'Recovered notes' })).toBeVisible();
  expect(screen.getByLabelText('Save status')).toHaveTextContent('离线');
});
