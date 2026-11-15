import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CaptureContextSurface } from '../../../../src/features/captures/detail/capture-context-surface';

afterEach(() => vi.unstubAllGlobals());
it('keeps the detail draft mounted while switching to Agent and restores the entry focus on return', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  const detail = (
    <div>
      <input aria-label="本地备注" defaultValue="未保存的内容" />
      <button data-capture-agent-trigger type="button">
        用 Agent 整理
      </button>
    </div>
  );
  const props = { detail, agent: <button type="button">Agent 操作</button>, onBack: vi.fn() };
  const view = render(<CaptureContextSurface {...props} showAgent={false} />);
  const draft = screen.getByRole('textbox', { name: '本地备注' });
  view.rerender(<CaptureContextSurface {...props} showAgent />);
  expect(draft).toBeInTheDocument();
  expect(draft).toHaveValue('未保存的内容');
  expect(screen.queryByRole('textbox', { name: '本地备注' })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Agent 操作' })).toBeVisible());
  view.rerender(<CaptureContextSurface {...props} showAgent={false} />);
  await waitFor(() => expect(screen.getByRole('textbox', { name: '本地备注' })).toBeVisible());
  expect(screen.getByRole('textbox', { name: '本地备注' })).toBe(draft);
  await waitFor(() => expect(screen.getByRole('button', { name: '用 Agent 整理' })).toHaveFocus());
});
