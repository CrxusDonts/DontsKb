import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { WorkspaceShell } from './workspace-shell';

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
