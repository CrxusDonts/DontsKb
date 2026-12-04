import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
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
    name: 'apply_document_candidate',
    status: 'waiting_confirmation',
    preview: '文章',
    outputPreview: '提案状态：等待用户确认',
    startedAt: '',
    durationMillis: 0,
    revision: 3,
  };
  render(<ExecutionItemView item={item} label="请求文章确认" />);
  expect(screen.getByRole('button', { name: item.name })).toHaveAccessibleDescription('请求文章确认 · 待确认');
  expect(screen.queryByText('结果待核实')).not.toBeInTheDocument();
});

it('opens failure parameters and output automatically and retries the read without re-executing', async () => {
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
  expect(screen.getByRole('button', { name: item.name })).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(await screen.findByRole('button', { name: /^重试$/ }));
  expect(await screen.findByRole('heading', { name: '参数' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '错误' })).toBeVisible();
  expect(screen.getByText(/"path": "table.columns"/)).toBeVisible();
  fireEvent.click(screen.getByText('诊断详情'));
  expect(screen.getByText('table.columns', { selector: 'code' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '重新执行' })).toBeNull();
});

it('shows a motion-aware indicator during a detail read and does not reuse old detail after switching item', async () => {
  const item: ExecutionItem = {
    id: 'a',
    taskId: 't',
    callId: 'c',
    kind: 'tool',
    name: 'read_document',
    status: 'completed',
    preview: '',
    outputPreview: '',
    startedAt: '',
    durationMillis: 0,
    revision: 1,
  };
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async (_task: string, id: string) =>
      id === 'a'
        ? { item, input: '旧输入', output: '旧输出', inputTruncated: false, outputTruncated: false }
        : new Promise<never>(() => {}),
  };
  const view = render(<ExecutionItemView item={item} api={api} label="读取材料" />);
  fireEvent.click(screen.getByRole('button', { name: 'read_document' }));
  expect(await screen.findByText('旧输入')).toBeVisible();
  view.rerender(<ExecutionItemView item={{ ...item, id: 'b' }} api={api} label="读取材料" />);
  expect(screen.queryByText('旧输入')).not.toBeInTheDocument();
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('正在读取详情');
  expect(status.querySelector('[data-slot="spinner"]')).toHaveClass('motion-safe:animate-spin');
});

it('keeps the invocation to one line and shows its preview when detail is unavailable', () => {
  const item: ExecutionItem = {
    id: 'w1',
    taskId: 't',
    callId: 'c1',
    kind: 'tool',
    name: 'write_file',
    status: 'completed',
    preview: 'outputs/piagent_architecture.png',
    outputPreview: '',
    startedAt: '',
    durationMillis: 120,
    revision: 1,
  };
  render(<ExecutionItemView item={item} label="编写代码文件" />);
  const toggle = screen.getByRole('button', { name: item.name });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/piagent_architecture/)).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByText('调用摘要 · outputs/piagent_architecture.png')).toBeVisible();
  expect(screen.getByText('详情暂不可用')).toBeVisible();
});

it('opens the workspace file from the expanded call', () => {
  const onOpenWorkspaceFile = vi.fn();
  const executionItem = vi.fn(async () => {
    throw Error('offline');
  });
  const item: ExecutionItem = {
    id: 'w-click',
    taskId: 't',
    callId: 'c-click',
    kind: 'tool',
    name: 'write_file',
    status: 'completed',
    preview: 'draw_arch.py',
    outputPreview: '',
    startedAt: '',
    durationMillis: 240,
    revision: 1,
  };
  render(
    <ExecutionItemView
      item={item}
      label="编写代码文件"
      api={{ executionItems: async () => ({ items: [] }), executionItem }}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />,
  );
  expect(executionItem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: item.name }));
  fireEvent.click(screen.getByRole('button', { name: '查看文件 draw_arch.py' }));
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith('draw_arch.py');
  expect(screen.getByRole('button', { name: item.name })).toHaveAttribute('aria-expanded', 'true');
});

it('shows recorded JSON on failure without turning incomplete previews into arguments', async () => {
  const item: ExecutionItem = {
    id: 'legacy-json',
    taskId: 't',
    callId: 'c2',
    kind: 'tool',
    name: 'write_file',
    status: 'failed',
    preview: '{"path":"draw_arch.py","content":"import matplotlib',
    outputPreview: '{"diagnostics":[{"message":"missing"}]}',
    startedAt: '',
    durationMillis: 50,
    revision: 1,
  };
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => ({
      item,
      input: '{"path":"draw_arch.py","content":"import matplotlib.pyplot as plt\\nplt.savefig(\\"out.png\\")\\n"}',
      output: '{"diagnostics":[{"message":"missing"}]}',
      inputTruncated: false,
      outputTruncated: false,
    }),
  };
  render(<ExecutionItemView item={item} label="编写代码文件" api={api} />);
  expect(screen.getByRole('button', { name: item.name })).toHaveAttribute('aria-expanded', 'true');
  expect(await screen.findByText(/"path": "draw_arch.py"/)).toBeVisible();
  expect(screen.getByText(/"message": "missing"/)).toBeVisible();
  fireEvent.click(screen.getByText('文件详情'));
  const fileCard = document.querySelector('[data-detail-view="file"]') as HTMLElement;
  expect(fileCard).toBeVisible();
  expect(fileCard.textContent).toContain('import matplotlib.pyplot as plt\nplt.savefig("out.png")');
  expect(screen.getByText('missing')).toBeVisible();
});

it('keeps successful commands quiet until opened and highlights nonzero exit status', async () => {
  const item: ExecutionItem = {
    id: 'exec-1',
    taskId: 't',
    callId: 'c-exec',
    kind: 'tool',
    name: 'execute',
    status: 'completed',
    preview: 'python3 draw_arch.py',
    outputPreview: '',
    startedAt: '',
    durationMillis: 1400,
    revision: 1,
  };
  const api = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => ({
      item,
      input: '{"command":"python3 draw_arch.py"}',
      output: '{"exitCode":0,"stdout":"Rendered outputs/piagent_architecture.svg\\nOK","stderr":""}',
      inputTruncated: false,
      outputTruncated: false,
    }),
  };
  const { rerender } = render(<ExecutionItemView item={item} label="运行代码" api={api} />);
  expect(screen.queryByText('python3 draw_arch.py')).toBeNull();
  expect(screen.queryByText('exit 0')).toBeNull();
  expect(document.querySelector('[data-slot="command-pill"]')).toBeNull();
  expect(screen.getByText('1.4s')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: item.name }));
  fireEvent.click(await screen.findByText('终端输出'));
  const terminalBlock = document.querySelector('[data-detail-view="terminal"]') as HTMLElement;
  expect(terminalBlock).toBeVisible();
  expect(within(terminalBlock).getByText('exit 0')).toBeVisible();
  expect(within(terminalBlock).getByText('$ python3 draw_arch.py')).toBeVisible();
  expect(within(terminalBlock).getByText('OK')).toBeVisible();
  expect(terminalBlock.textContent).not.toContain('{"command"');

  rerender(
    <ExecutionItemView
      item={{ ...item, id: 'exec-fail', status: 'failed', outputPreview: 'exit code: 1' }}
      label="运行代码"
      sandboxExitCode={1}
    />,
  );
  const failedBadge = document.querySelector('[data-slot="command-exit-badge"]') as HTMLElement;
  expect(failedBadge).toHaveTextContent('exit 1');
  expect(failedBadge).toBeVisible();
});

it('renders edit_file before/after multiline code and search/extract readable views', async () => {
  const editItem: ExecutionItem = {
    id: 'edit-1',
    taskId: 't',
    callId: 'c-edit',
    kind: 'tool',
    name: 'edit_file',
    status: 'completed',
    preview: 'draw_arch.py',
    outputPreview: '',
    startedAt: '',
    durationMillis: 180,
    revision: 1,
  };
  const editApi = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => ({
      item: editItem,
      input: '{"path":"draw_arch.py","old_str":"dpi = 72","new_str":"dpi = 150\\nfont = \\"Inter\\""}',
      output: '{"message":"已更新 1 处内容"}',
      inputTruncated: false,
      outputTruncated: false,
    }),
  };
  const view = render(
    <ExecutionItemView item={editItem} label="修改代码文件" api={editApi} onOpenWorkspaceFile={vi.fn()} />,
  );
  fireEvent.click(screen.getByRole('button', { name: editItem.name }));
  fireEvent.click(await screen.findByText('文件详情'));
  expect(await screen.findByText('替换前')).toBeVisible();
  expect(screen.getByRole('button', { name: '查看文件' })).toBeVisible();
  expect(screen.queryByText(/工作台/)).not.toBeInTheDocument();
  expect(screen.getByText('替换后')).toBeVisible();
  expect(screen.getByText('dpi = 72')).toBeVisible();
  expect(document.querySelector('[data-detail-view="file"]')?.textContent).toContain('dpi = 150\nfont = "Inter"');
  expect(screen.getByText('已更新 1 处内容')).toBeVisible();

  const searchItem: ExecutionItem = {
    id: 'search-1',
    taskId: 't',
    callId: 'c-search',
    kind: 'tool',
    name: 'tavily_search',
    status: 'completed',
    preview: 'PiAgent architecture',
    outputPreview: '',
    startedAt: '',
    durationMillis: 850,
    revision: 1,
  };
  const searchApi = {
    executionItems: async () => ({ items: [] }),
    executionItem: async () => ({
      item: searchItem,
      input: '{"query":"PiAgent architecture"}',
      output: JSON.stringify({
        sources: [
          {
            title: 'PiAgent Core Loop',
            url: 'https://docs.piagent.dev/core',
            content: 'Minimalist ReAct loop with fenced workspace sandbox.',
          },
          {
            title: 'Unsafe Result',
            url: 'javascript:alert(1)',
            content: 'Should render without clickable link.',
          },
        ],
      }),
      inputTruncated: false,
      outputTruncated: false,
    }),
  };
  view.rerender(<ExecutionItemView item={searchItem} label="搜索互联网" api={searchApi} />);
  fireEvent.click(await screen.findByText('搜索结果'));
  expect(await screen.findByText('PiAgent Core Loop')).toBeVisible();
  const safeLink = screen.getByRole('link', { name: 'PiAgent Core Loop' });
  expect(safeLink).toHaveAttribute('href', 'https://docs.piagent.dev/core');
  expect(screen.queryByRole('link', { name: 'Unsafe Result' })).not.toBeInTheDocument();
  expect(screen.getByText('Unsafe Result')).toBeVisible();
});

it.each([
  ['tavily_search', 'search'],
  ['search_knowledge', 'search'],
  ['tavily_extract', 'globe'],
  ['tavily_crawl', 'globe'],
  ['tavily_research', 'globe'],
  ['read_document', 'file-text'],
  ['read_capture', 'file-text'],
  ['read_block_source', 'file-text'],
  ['write_file', 'file-code'],
  ['edit_file', 'file-code'],
  ['read_file', 'file-code'],
  ['publish_workspace_output', 'file-code'],
  ['load_skill_through_path', 'sparkles'],
  ['execute', 'terminal'],
  ['inspect_sandbox_image', 'eye'],
  ['inspect_document_artifact', 'eye'],
  ['prepare_document_artifact', 'image'],
  ['revise_document_artifact', 'image'],
  ['prepare_document_create', 'file-pen'],
  ['prepare_document_edit', 'file-pen'],
  ['apply_document_candidate', 'file-pen'],
  ['query_connection', 'plug'],
  ['web_search', 'globe'],
  ['sql.query', 'database'],
  ['custom_unknown_tool', 'wrench'],
] as const)('maps tool %s to semantic micro-icon category %s', (toolName, expectedCategory) => {
  const item: ExecutionItem = {
    id: `icon-${toolName}`,
    taskId: 't',
    callId: `c-${toolName}`,
    kind: 'tool',
    name: toolName,
    status: 'completed',
    preview: '',
    outputPreview: '',
    startedAt: '',
    durationMillis: 100,
    revision: 1,
  };
  const { container } = render(<ExecutionItemView item={item} label="步骤" />);
  expect(container.querySelector(`[data-tool-icon="${expectedCategory}"]`)).toBeInTheDocument();
});

it('retains an approved preview from an old row without presenting it as a recorded parameter or result', async () => {
  const item: ExecutionItem = {
    id: 'older',
    taskId: 't',
    callId: 'c',
    kind: 'tool',
    name: 'lookup',
    status: 'failed',
    preview: '输入摘要',
    outputPreview: '已记录的失败提示',
    startedAt: '',
    durationMillis: 0,
    revision: 1,
  };
  const api = {
    executionItems: async () => ({ items: [item] }),
    executionItem: async () => ({ item, input: '', output: '', inputTruncated: false, outputTruncated: false }),
  };
  render(<ExecutionItemView item={item} label="查询" api={api} />);
  await screen.findByText('未记录参数或文本返回。');
  expect(screen.getByText('返回摘要 · 已记录的失败提示')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '错误' })).toBeNull();
  expect(screen.queryByRole('heading', { name: '参数' })).toBeNull();
});

it('shows the running spinner, hides 已返回 in favor of duration for completed items, and uses 13px narration on the stepper rail', () => {
  const runningItem: ExecutionItem = {
    id: 'run-1',
    taskId: 't',
    callId: 'c3',
    kind: 'tool',
    name: 'execute',
    status: 'running',
    preview: 'python draw.py',
    outputPreview: '',
    startedAt: '',
    durationMillis: 0,
    revision: 1,
  };
  const { rerender } = render(<ExecutionItemView item={runningItem} label="运行代码" />);
  expect(screen.getByRole('button', { name: runningItem.name })).toHaveAccessibleDescription('运行代码 · 执行中');
  expect(screen.getByLabelText('执行中')).toBeVisible();

  rerender(
    <ExecutionItemView
      item={{ ...runningItem, id: 'done-1', status: 'completed', durationMillis: 800 }}
      label="运行代码"
    />,
  );
  expect(screen.queryByText('已返回')).not.toBeInTheDocument();
  expect(screen.getByText('0.8s')).toBeVisible();

  rerender(
    <ExecutionItemView
      item={{ ...runningItem, id: 'msg-1', kind: 'message', status: 'completed', preview: '先检查输入数据。' }}
      label="助手"
    />,
  );
  const narration = screen.getByText('先检查输入数据。');
  expect(narration.parentElement).toHaveClass('text-[13px]');
  expect(narration.closest('[data-slot="execution-note"]')).toBeInTheDocument();
});

it('renders kind=compaction as a quiet collapsible row and fetches handoff summary strictly on demand', async () => {
  const compactionItem: ExecutionItem = {
    id: 'compact-1',
    taskId: 't',
    callId: 'c-compact',
    kind: 'compaction',
    name: 'context_compaction',
    status: 'completed',
    preview: '释放约 42k tokens · 压缩 6 轮',
    outputPreview: '',
    startedAt: '2026-12-04T10:00:00Z',
    durationMillis: 920,
    revision: 1,
  };
  let attempts = 0;
  const executionItem = vi.fn(async () => {
    attempts++;
    if (attempts === 1) throw new Error('network error');
    return {
      item: compactionItem,
      input: '',
      output: '## 交接摘要\n\n- 已核实 API 契约与权限模型\n- 待补充单测覆盖',
      inputTruncated: false,
      outputTruncated: false,
    };
  });
  const api = {
    executionItems: async () => ({ items: [compactionItem] }),
    executionItem,
  };

  const { container } = render(<ExecutionItemView item={compactionItem} label="自动压缩上下文" api={api} />);
  expect(container.querySelector('[data-slot="tool"]')).toBeNull();
  expect(container.querySelector('[data-slot="execution-compaction"]')).toBeInTheDocument();
  const trigger = screen.getByRole('button', { name: /已自动压缩较早上下文/ });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveTextContent('释放约 42k tokens · 压缩 6 轮');
  expect(executionItem).not.toHaveBeenCalled();

  // First open fails -> inline retry
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(await screen.findByRole('alert')).toHaveTextContent('摘要暂时无法加载');
  expect(executionItem).toHaveBeenCalledTimes(1);

  // Retry succeeds -> renders Markdown summary
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('heading', { name: '交接摘要' })).toBeVisible();
  expect(screen.getByText('已核实 API 契约与权限模型')).toBeVisible();
  expect(executionItem).toHaveBeenCalledTimes(2);

  // Collapsing and re-expanding reuses cached detail without refetching
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('heading', { name: '交接摘要' })).toBeVisible();
  expect(executionItem).toHaveBeenCalledTimes(2);
});
