import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  type ExecutionItem,
  ExecutionItemView,
} from '../../../../../src/features/personal-agent/messages/execution-item';

it('distinguishes an approval waiting for a decision from an unknown write', () => {
  const item: ExecutionItem = {
    id: 'approval',
    taskId: 't',
    callId: 'call',
    kind: 'tool',
    name: 'request_document_approval',
    status: 'waiting_confirmation',
    preview: '文章',
    outputPreview: '提案状态：等待用户确认',
    startedAt: '',
    durationMillis: 0,
    revision: 3,
  };
  render(<ExecutionItemView item={item} label="请求文章确认" />);
  expect(screen.getByText('待确认', { exact: true })).toBeVisible();
  expect(screen.queryByText('结果待核实')).not.toBeInTheDocument();
});

it('loads actual input and diagnostics on demand and recovers a failed read without executing a tool', async () => {
  const item: ExecutionItem = {
    id: 'i',
    taskId: 't',
    callId: 'call',
    kind: 'tool',
    name: 'prepare_document_create',
    status: 'needs_correction',
    preview: '文章',
    outputPreview: '缺少列定义',
    startedAt: '',
    durationMillis: 1200,
    revision: 2,
  };
  let attempts = 0;
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => {
      if (++attempts === 1) throw new Error('offline');
      return {
        item,
        input: '{"title":"文章"}',
        output: '{"diagnostics":[{"path":"table.columns","message":"缺少列定义"}]}',
        inputTruncated: false,
        outputTruncated: false,
      };
    },
  };
  render(<ExecutionItemView item={item} label="生成文章候选" api={api} />);
  expect(screen.queryByRole('heading', { name: '输入' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('生成文章候选'));
  fireEvent.click(await screen.findByRole('button', { name: /^重试$/ }));
  expect(await screen.findByRole('heading', { name: '输入' })).toBeVisible();
  expect(screen.getByText(/table.columns/)).toBeVisible();
  expect(screen.queryByRole('button', { name: '重新执行' })).not.toBeInTheDocument();
});
