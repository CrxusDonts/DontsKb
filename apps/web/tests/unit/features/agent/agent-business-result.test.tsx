import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AgentBusinessResult } from '../../../../src/features/agent/agent-business-result';

afterEach(cleanup);
const answer = JSON.stringify({ title: '公开标题', summary: '文章摘要', slug: 'pi-agent', tags: ['Agent', '架构'] });

it('presents blog metadata as readable fields and only reveals the raw protocol on demand', async () => {
  render(
    <AgentBusinessResult
      purpose="blog_metadata"
      text={answer}
      state="final"
      status="completed"
      request="内部自动指令"
    />,
  );
  expect(screen.getByRole('heading', { name: '发布信息建议' })).toBeVisible();
  expect(screen.getByText('公开标题', { selector: 'dd' })).toBeVisible();
  expect(screen.getByText('文章摘要')).toBeVisible();
  expect(screen.getByText('pi-agent')).toBeVisible();
  expect(screen.queryByText(answer)).not.toBeInTheDocument();
  expect(screen.queryByText('内部自动指令')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('原始请求与响应'));
  await waitFor(() => expect(screen.getByText('内部自动指令')).toBeVisible());
  expect(screen.getByText(answer)).toBeVisible();
});

it('keeps streaming and cancelled task output from looking like a completed result', () => {
  const { rerender } = render(
    <AgentBusinessResult purpose="blog_metadata" text={'{"title":'} state="provisional" status="running" />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('正在整理发布信息');
  expect(screen.queryByText('{"title":')).not.toBeInTheDocument();
  rerender(<AgentBusinessResult purpose="blog_metadata" text={answer} state="interrupted" status="cancelled" />);
  expect(screen.getByText('任务已取消，现有内容已保留。')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '发布信息建议' })).not.toBeInTheDocument();
});

it('reports invalid output without silently formatting arbitrary JSON as a success', () => {
  render(<AgentBusinessResult purpose="blog_metadata" text='{"secret":"value"}' state="final" status="completed" />);
  expect(screen.getByRole('alert')).toHaveTextContent('发布信息未能解析');
  expect(screen.queryByText('{"secret":"value"}')).not.toBeInTheDocument();
});

it('does not present a completed run as a successful result when its task failed acceptance', () => {
  render(
    <AgentBusinessResult purpose="blog_metadata" text={answer} state="final" status="completed" taskStatus="blocked" />,
  );
  expect(screen.getByText('任务尚未通过验收，请回到发布窗口检查或重新整理。')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '发布信息建议' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /原始请求与响应/ })).toHaveTextContent('失败');
});

it('keeps an explicitly requested JSON reply in normal chat intact', () => {
  render(<AgentBusinessResult purpose="chat" text={answer} state="final" status="completed" />);
  expect(screen.getByText(answer)).toBeVisible();
  expect(screen.queryByText('发布信息建议')).not.toBeInTheDocument();
});

it('does not treat a capture model reply as the accepted business result', () => {
  render(
    <AgentBusinessResult purpose="capture_enrichment" text='{"title":"口头回复"}' state="final" status="completed" />,
  );
  expect(screen.getByText(/整理结果以任务材料为准/)).toBeVisible();
  expect(screen.queryByText('口头回复')).not.toBeInTheDocument();
});
