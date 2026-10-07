import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentMarkdown } from '../../../../src/features/agent/agent-markdown';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/documents/fixture">{children}</a>,
}));
vi.mock('../../../../src/platform/runtime', () => ({ getPlatform: () => ({ apiOrigin: 'http://localhost:3000' }) }));

it('renders tables and lists while refusing raw HTML, unsafe links and remote images', () => {
  const view = render(
    <AgentMarkdown
      text={
        '| 来源 | 结论 |\n| --- | --- |\n| 文档 | 已核实 |\n\n- 资料\n\n[外部链接](https://example.test)\n\n[危险链接](javascript:alert(1))\n\n![远程图片](https://example.test/image.png)\n\n<img src="https://example.test/raw.png" onerror="alert(1)">'
      }
    />,
  );
  expect(screen.getByRole('table')).toHaveTextContent('文档已核实');
  expect(screen.getByRole('list')).toHaveTextContent('资料');
  expect(screen.getByRole('link', { name: '外部链接' })).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.queryByRole('link', { name: '危险链接' })).not.toBeInTheDocument();
  expect(view.container.querySelector('img')).toBeNull();
  expect(screen.getByText('[图片：远程图片]')).toBeInTheDocument();
});
