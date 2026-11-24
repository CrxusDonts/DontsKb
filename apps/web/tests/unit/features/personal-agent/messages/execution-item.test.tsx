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
  expect(screen.getByText('待确认', { exact: true })).toBeVisible();
  expect(screen.queryByText('结果待核实')).not.toBeInTheDocument();
});

it('loads human-readable diagnostics on demand, recovers a failed read without re-executing, and keeps raw JSON behind a toggle', async () => {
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
  expect(await screen.findByText('table.columns')).toBeVisible();
  expect(screen.getByText('缺少列定义')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '输入' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重新执行' })).not.toBeInTheDocument();

  const rawToggle = screen.getByRole('button', { name: '原始参数与返回' });
  expect(rawToggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(rawToggle);
  expect(rawToggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('heading', { name: '输入' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '返回与诊断' })).toBeVisible();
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
  fireEvent.click(screen.getByText('读取材料'));
  expect(await screen.findByText('旧输入')).toBeVisible();
  view.rerender(<ExecutionItemView item={{ ...item, id: 'b' }} api={api} label="读取材料" />);
  expect(screen.queryByText('旧输入')).not.toBeInTheDocument();
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('正在读取详情');
  expect(status.querySelector('svg')).toHaveClass('motion-reduce:animate-none');
});

it('aligns label and workspace filename micro-pill on a single row without line-clamp wrapping', () => {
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
  const label = screen.getByText('编写代码文件');
  const pill = screen.getByText('outputs/piagent_architecture.png');
  expect(label).toHaveClass('shrink-0');
  expect(pill).toHaveClass('font-mono', 'truncate');
  expect(pill).not.toHaveClass('line-clamp-1');
  expect(pill).toHaveAttribute('data-workspace-file-pill', 'outputs/piagent_architecture.png');
});

it('opens workspace file directly when clicking the filename micro-pill without toggling step detail', () => {
  const onOpenWorkspaceFile = vi.fn();
  const executionItem = vi.fn();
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
  const pillButton = screen.getByRole('button', { name: '查看文件 draw_arch.py' });
  expect(pillButton).toHaveTextContent('draw_arch.py');
  expect(pillButton.getAttribute('title')).not.toContain('工作台');
  fireEvent.click(pillButton);
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith('draw_arch.py');
  expect(executionItem).not.toHaveBeenCalled();
  const stepTrigger = document.querySelector('[data-slot="chain-of-thought-step-trigger"]');
  expect(stepTrigger).toHaveAttribute('aria-expanded', 'false');
});

it('hides legacy raw JSON previews in the summary row and shows semantic detail before raw JSON toggle', async () => {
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
  expect(screen.queryByText(/draw_arch\.py/)).not.toBeInTheDocument();
  expect(screen.queryByText(/diagnostics/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByText('编写代码文件'));
  expect(await screen.findByText('draw_arch.py')).toBeVisible();
  expect(screen.getByText('missing')).toBeVisible();
  const fileCard = document.querySelector('[data-detail-view="file"]') as HTMLElement;
  expect(fileCard).toBeInTheDocument();
  // Real newline code instead of escaped JSON string
  expect(fileCard.textContent).toContain('import matplotlib.pyplot as plt\nplt.savefig("out.png")');
  expect(screen.queryByText(/"path": "draw_arch\.py"/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '原始参数与返回' }));
  expect(screen.getByText(/"path": "draw_arch\.py"/)).toBeVisible();
  expect(screen.getByText(/"message": "missing"/)).toBeVisible();
});

it('renders execute steps with dark charcoal command pill, moss-green exit 0 badge, and a mini terminal detail view without raw JSON wall', async () => {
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
  const commandPill = document.querySelector('[data-slot="command-pill"]') as HTMLElement;
  expect(commandPill).toBeInTheDocument();
  expect(commandPill).toHaveTextContent('$ python3 draw_arch.py');
  expect(commandPill).toHaveClass('bg-kb-code-bg', 'text-kb-code-fg');
  const exitBadge = document.querySelector('[data-slot="command-exit-badge"]') as HTMLElement;
  expect(exitBadge).toBeInTheDocument();
  expect(exitBadge).toHaveTextContent('exit 0');
  expect(exitBadge).toHaveClass('bg-kb-success-tint', 'text-kb-success');
  expect(screen.getByText('1.4s')).toBeVisible();

  fireEvent.click(screen.getByText('运行代码'));
  const block = await screen.findByText(/Rendered outputs\/piagent_architecture\.svg/);
  const terminalBlock = block.closest('[data-detail-view="terminal"]') as HTMLElement;
  expect(within(terminalBlock).getByText('exit 0')).toBeVisible();
  expect(within(terminalBlock).getByText('$ python3 draw_arch.py')).toBeVisible();
  expect(terminalBlock.textContent).toContain('Rendered outputs/piagent_architecture.svg\nOK');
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
  expect(failedBadge).toHaveClass('bg-kb-danger-tint', 'text-kb-danger');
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
  fireEvent.click(screen.getByText('修改代码文件'));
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
  ['custom_unknown_tool', 'sparkles'],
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

it('shows spinning LoaderCircle for running items, hides 已返回 in favor of duration for completed items, and uses 13px narration on the stepper rail', () => {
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
  expect(screen.getByText('执行中')).toBeVisible();
  expect(document.querySelector('svg.motion-safe\\:animate-spin')).toBeInTheDocument();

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
  expect(narration.closest('[data-slot="chain-of-thought-step"]')).toHaveAttribute('data-variant', 'note');
});
