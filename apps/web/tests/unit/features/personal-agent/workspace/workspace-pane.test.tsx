import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewHost, useReviewHost } from '../../../../../src/features/personal-agent/approval/review-host';
import { WorkspacePane } from '../../../../../src/features/personal-agent/workspace/workspace-pane';
import type {
  ArtifactViewMode,
  WorkspaceTab,
  WorkspaceTaskData,
} from '../../../../../src/features/personal-agent/workspace/workspace-types';

vi.mock('../../../../../src/features/personal-agent/workspace/previewers/preview-router', () => ({
  PreviewRouter: ({ asset, viewMode }: { asset: { fileName: string }; viewMode?: ArtifactViewMode | undefined }) => (
    <div data-testid="mock-preview-router" data-view-mode={viewMode ?? ''}>
      预览：{asset.fileName}
    </div>
  ),
}));

afterEach(cleanup);

const sampleTask: WorkspaceTaskData = {
  taskId: 'task-1',
  goal: '分析 Q3 销售表并输出图表',
  status: 'completed',
  sandbox: { status: 'idle', allowInternet: false, resumable: true },
  outputs: [
    {
      id: 'out-html',
      taskId: 'task-1',
      relativePath: 'outputs/chart.html',
      workspacePath: '/home/user/workspace/outputs/chart.html',
      fileName: 'chart.html',
      role: 'output',
      contentType: 'text/html',
      size: 4096,
      sha256: 'a'.repeat(64),
      assetId: 'asset-html',
      sourceKind: 'explicit',
      version: 2,
      deliveryStatus: 'delivered',
    },
  ],
  deliveries: [],
  inputAssets: [
    {
      assetId: 'asset-csv',
      fileName: 'q3.csv',
      contentType: 'text/csv',
      size: 1024,
      sha256: 'b'.repeat(64),
      sandboxPath: 'inputs/files/q3.csv',
    },
  ],
  materials: [],
  proposals: [],
  files: [
    {
      path: 'inputs/files/q3.csv',
      area: 'inputs',
      fileName: 'q3.csv',
      size: 1024,
      contentType: 'text/csv',
      assetId: 'asset-csv',
      role: 'input',
    },
    {
      path: 'outputs/chart.html',
      area: 'outputs',
      fileName: 'chart.html',
      size: 4096,
      contentType: 'text/html',
      assetId: 'asset-html',
      role: 'output',
    },
  ],
  commands: [
    {
      callId: 'cmd-1',
      command: 'python plot.py',
      state: 'succeeded',
      exitCode: 0,
      stdout: 'OK\n',
      stderr: '',
      durationMs: 350,
    },
  ],
};

it.each(['removed', 'replaced'] as const)('keeps a %s exact file selection from showing a different asset', change => {
  const output = sampleTask.outputs[0]!;
  const other = { ...output, id: 'other', fileName: 'other.html' };
  const outputs =
    change === 'removed' ? [other] : [{ ...output, version: output.version + 1, assetId: 'new-bytes' }, other];
  render(
    <WorkspacePane
      tasks={[{ ...sampleTask, outputs }]}
      selectedTaskId={sampleTask.taskId}
      selection={{
        kind: 'output',
        id: output.id,
        version: output.version,
        sha256: output.sha256,
        taskId: sampleTask.taskId,
      }}
      activeTab="outputs"
      onSelectTask={vi.fn()}
      onLocateTask={vi.fn()}
      onTabChange={vi.fn()}
      onSelectItem={vi.fn()}
      activeReviewProposalId={null}
      reviewPortalRef={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText('此文件版本当前不可用')).toBeVisible();
  expect(screen.queryByTestId('mock-preview-router')).toBeNull();
});

it.each(['q3.csv', 'missing.csv'])('keeps an unresolved workspace path %s out of the preview', path => {
  const file = sampleTask.files[0]!;
  render(
    <WorkspacePane
      tasks={[{ ...sampleTask, files: [file, { ...file, path: 'inputs/archive/q3.csv' }] }]}
      selectedTaskId={sampleTask.taskId}
      selection={{ kind: 'file', path }}
      activeTab="files"
      onSelectTask={vi.fn()}
      onTabChange={vi.fn()}
      onSelectItem={vi.fn()}
      activeReviewProposalId={null}
      reviewPortalRef={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const files = within(screen.getByRole('tabpanel', { name: /^文件/ }));
  expect(files.getByText('请选择要预览的文件。')).toBeVisible();
  expect(files.queryByTestId('mock-preview-router')).toBeNull();
  expect(files.getAllByRole('button', { name: 'q3.csv' })).toHaveLength(2);
});

describe('WorkspacePane v2 canvas and external ReviewHost', () => {
  it('distinguishes a replacement proposal from a rejected one with the same article title', () => {
    const pending = {
      id: 'latest',
      taskId: sampleTask.taskId,
      kind: 'document_edit',
      status: 'pending',
      targetId: 'checklist',
      summary: '修改文章：回调上线清单',
      baseRevision: 1,
      goalRevision: 2,
      digest: 'a'.repeat(64),
      expiresAt: '2099-01-01T00:00:00Z',
    } as const;
    const rejected = { ...pending, id: 'old', status: 'rejected', goalRevision: 1 } as const;
    const open = vi.fn();
    render(
      <WorkspacePane
        tasks={[{ ...sampleTask, outputs: [], proposals: [rejected, pending] }]}
        selectedTaskId={sampleTask.taskId}
        selection={{ kind: 'proposal', id: rejected.id }}
        activeTab="outputs"
        onSelectTask={vi.fn()}
        onLocateTask={vi.fn()}
        onTabChange={vi.fn()}
        onSelectItem={vi.fn()}
        activeReviewProposalId={rejected.id}
        reviewPortalRef={vi.fn()}
        onOpenProposalReview={open}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('tab', { name: /已拒绝 · 修改文章/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: /待确认 · 修改文章/ }));
    expect(open).toHaveBeenCalledWith(pending.id);
  });

  it('renders 2-level header with Preview/Source toggle, folds inputs into Files, splits Terminal tab, and retires 工作台', () => {
    const onArticleAction = vi.fn();
    const onClose = vi.fn();
    function Harness() {
      const [tab, setTab] = useState<WorkspaceTab>('outputs');
      return (
        <WorkspacePane
          tasks={[sampleTask]}
          selectedTaskId="task-1"
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={{ kind: 'output', id: 'out-html', taskId: sampleTask.taskId, version: 2 }}
          onSelectItem={() => {}}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={onClose}
          onArticleAction={onArticleAction}
        />
      );
    }

    render(<Harness />);
    expect(screen.getByRole('region', { name: '产物预览' })).toBeVisible();
    expect(screen.queryByText(/工作台/)).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /输入/ })).not.toBeInTheDocument();
    expect(document.querySelector('[data-canvas-context-strip]')).toBeNull();

    // Primary 44px header controls preview/source mode directly
    expect(screen.getByTestId('mock-preview-router')).toHaveTextContent('预览：chart.html');
    expect(screen.getByTestId('mock-preview-router')).toHaveAttribute('data-view-mode', 'preview');
    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(screen.getByTestId('mock-preview-router')).toHaveAttribute('data-view-mode', 'source');

    // Sandbox badges stay out of Outputs preview
    expect(screen.queryByText('沙箱热保持')).not.toBeInTheDocument();
    expect(screen.queryByText('离线')).not.toBeInTheDocument();

    // Files tab contains folded input files (q3.csv)
    fireEvent.mouseDown(screen.getByRole('tab', { name: '文件 (2)' }));
    fireEvent.click(screen.getByRole('tab', { name: '文件 (2)' }));
    expect(screen.getByRole('region', { name: '文件与终端' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'q3.csv' })).toBeVisible();

    // Dedicated Terminal tab shows sandbox environment status and command output
    fireEvent.mouseDown(screen.getByRole('tab', { name: '终端 (1)' }));
    fireEvent.click(screen.getByRole('tab', { name: '终端 (1)' }));
    expect(screen.getByText('沙箱热保持')).toBeVisible();
    expect(screen.getByText('离线')).toBeVisible();
    expect(screen.getByText('$ python plot.py')).toBeVisible();
    expect(screen.getByText('exit 0')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '关闭产物预览' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides the slim 36px secondary context strip for a pure single deliverable with no extra sections', () => {
    const pureArtifactTask: WorkspaceTaskData = {
      ...sampleTask,
      sandbox: undefined,
      inputAssets: [],
      files: [],
      commands: [],
      materials: [],
    };

    const { container } = render(
      <WorkspacePane
        tasks={[pureArtifactTask]}
        selectedTaskId="task-1"
        onSelectTask={() => {}}
        activeTab="outputs"
        onTabChange={() => {}}
        selection={{ kind: 'output', id: 'out-html', taskId: sampleTask.taskId, version: 2 }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
      />,
    );

    expect(container.querySelector('[data-canvas-context-strip]')).toBeNull();
    expect(screen.queryByRole('tablist', { name: '产物列表' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '预览' })).toBeVisible();
    expect(screen.getByRole('radio', { name: '源码' })).toBeVisible();
  });

  it('inlines compact multi-task switcher with locate button and shows artifact switcher chips when multiple items exist', () => {
    const onLocateTask = vi.fn();
    const secondTask: WorkspaceTaskData = {
      ...sampleTask,
      taskId: 'task-2',
      goal: '绘制系统架构图',
      outputs: [
        sampleTask.outputs[0]!,
        {
          ...sampleTask.outputs[0]!,
          id: 'out-png',
          relativePath: 'outputs/arch.png',
          workspacePath: '/home/user/workspace/outputs/arch.png',
          fileName: 'arch.png',
          contentType: 'image/png',
          assetId: 'asset-png',
        },
      ],
    };

    render(
      <WorkspacePane
        tasks={[sampleTask, secondTask]}
        selectedTaskId="task-2"
        onSelectTask={() => {}}
        onLocateTask={onLocateTask}
        activeTab="outputs"
        onTabChange={() => {}}
        selection={{ kind: 'output', id: 'out-html', taskId: sampleTask.taskId, version: 2 }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole('tablist', { name: '产物列表' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '定位到对话' }));
    expect(onLocateTask).toHaveBeenCalledWith('task-2');
  });

  it('portals review into externalHost target and restores focus on Escape without IME interference', async () => {
    function Inner() {
      const host = useReviewHost()!;
      const btnRef = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={btnRef} type="button" onClick={() => host.open('p-1')}>
            查看差异
          </button>
          {host.selected === 'p-1' &&
            host.target &&
            createPortal(
              <section aria-label="审阅文章">
                <p>提案差异内容</p>
              </section>,
              host.target,
            )}
        </>
      );
    }
    function Outer() {
      const [target, setTarget] = useState<HTMLDivElement | null>(null);
      const [activeId, setActiveId] = useState<string | null>(null);
      return (
        <div>
          <ReviewHost
            externalHost={{
              target,
              onOpen: id => setActiveId(id),
              onClose: () => setActiveId(null),
            }}
          >
            <Inner />
          </ReviewHost>
          <div data-testid="external-portal" ref={setTarget} data-active={activeId ?? ''} />
        </div>
      );
    }

    render(<Outer />);
    const trigger = screen.getByRole('button', { name: '查看差异' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole('region', { name: '审阅文章' })).toBeVisible();
    expect(screen.getByTestId('external-portal')).toHaveAttribute('data-active', 'p-1');

    // Composing Escape must NOT close the review
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true, keyCode: 229 });
    expect(screen.getByRole('region', { name: '审阅文章' })).toBeVisible();

    // Non-composing Escape closes review and restores focus
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: '审阅文章' })).toBeNull();
    expect(screen.getByTestId('external-portal')).toHaveAttribute('data-active', '');
  });

  it('does not call externalHost.onClose on scope changes when no review is open, and captures trigger on requestOpenId', () => {
    const onClose = vi.fn();
    function Harness({ scope }: { scope: string }) {
      const [target, setTarget] = useState<HTMLDivElement | null>(null);
      const [req, setReq] = useState<{ id: string | null; seq: number }>({ id: null, seq: 0 });
      function Body() {
        const host = useReviewHost()!;
        return host.selected === 'p-2' && host.target
          ? createPortal(<section aria-label="审阅文章">右侧审阅</section>, host.target)
          : null;
      }
      return (
        <div>
          <button type="button" onClick={() => setReq(prev => ({ id: 'p-2', seq: prev.seq + 1 }))}>
            提案胶囊
          </button>
          <ReviewHost
            scope={scope}
            externalHost={{
              target,
              requestOpenId: req.id,
              requestOpenSeq: req.seq,
              onClose,
            }}
          >
            <Body />
          </ReviewHost>
          <div ref={setTarget} />
        </div>
      );
    }

    const view = render(<Harness scope="scope-1" />);
    expect(onClose).not.toHaveBeenCalled();

    view.rerender(<Harness scope="scope-2" />);
    expect(onClose).not.toHaveBeenCalled();

    const pill = screen.getByRole('button', { name: '提案胶囊' });
    pill.focus();
    fireEvent.click(pill);
    expect(screen.getByRole('region', { name: '审阅文章' })).toBeVisible();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: '审阅文章' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('auto-routes to Files when only scratch scripts exist without rendering dead empty Outputs tab', () => {
    const scriptsOnlyTask: WorkspaceTaskData = {
      ...sampleTask,
      taskId: 'task-scripts',
      outputs: [],
      files: [
        {
          path: 'draw_arch.py',
          area: 'workspace',
          fileName: 'draw_arch.py',
          size: 128,
          contentType: 'text/x-python',
          assetId: 'asset-py',
          role: 'source',
        },
      ],
    };

    function ScriptsOnlyHarness() {
      const [tab, setTab] = useState<WorkspaceTab>('outputs');
      return (
        <WorkspacePane
          tasks={[scriptsOnlyTask]}
          selectedTaskId="task-scripts"
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={null}
          onSelectItem={() => {}}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={() => {}}
        />
      );
    }

    render(<ScriptsOnlyHarness />);
    // Dead empty 产物 tab is hidden; view lands directly on 文件 (1) with 终端 (1) available
    expect(screen.queryByRole('tab', { name: /产物/ })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '文件 (1)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('mock-preview-router')).toHaveTextContent('预览：draw_arch.py');
    fireEvent.mouseDown(screen.getByRole('tab', { name: '终端 (1)' }));
    fireEvent.click(screen.getByRole('tab', { name: '终端 (1)' }));
    expect(screen.getByText('$ python plot.py')).toBeVisible();
  });

  it('renders typed material card items and expandable raw text folded under Files without a separate Inputs tab', async () => {
    const webMaterial = {
      id: 'mat-web',
      title: '外部网页检索',
      documentId: null,
      captureId: null,
      externalSource: 'tavily',
      revision: 1,
      characters: 120,
      byteSize: 120,
      card: {
        kind: 'web_search' as const,
        subtitle: 'docs.example.com · 1 个来源',
        summary: '检索来源摘要',
        url: 'https://docs.example.com',
        items: [
          {
            title: 'Reference Guide',
            url: 'https://docs.example.com/ref',
            domain: 'docs.example.com',
            snippet: 'Typed snippet from backend card.',
          },
        ],
      },
    };
    const readMaterial = vi.fn(async () => ({
      material: { ...webMaterial, sha256: 'abc', readCharacters: 120 },
      offset: 0,
      text: 'RAW_INPUT_PAGE_TEXT',
      card: webMaterial.card,
    }));

    function MaterialsHarness() {
      const [tab, setTab] = useState<WorkspaceTab>('files');
      return (
        <WorkspacePane
          tasks={[{ ...sampleTask, files: [], inputAssets: [], materials: [webMaterial] }]}
          selectedTaskId="task-1"
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={null}
          onSelectItem={() => {}}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={() => {}}
          readMaterial={readMaterial}
        />
      );
    }

    render(<MaterialsHarness />);
    expect(await screen.findByText('检索来源摘要')).toBeVisible();
    expect(screen.getByText('Reference Guide')).toBeVisible();
    const link = screen.getByRole('link', { name: '打开原网页' });
    expect(link).toHaveAttribute('href', 'https://docs.example.com/ref');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(screen.getByText('查看冻结原文'));
    expect(screen.getByLabelText('冻结原文')).toHaveTextContent('RAW_INPUT_PAGE_TEXT');
  });

  it('selects and previews the targeted workspace file when selection has kind=file', () => {
    const multiFileTask: WorkspaceTaskData = {
      ...sampleTask,
      files: [
        ...sampleTask.files,
        {
          path: 'draw_arch.py',
          area: 'workspace',
          fileName: 'draw_arch.py',
          size: 256,
          contentType: 'text/x-python',
          assetId: 'asset-draw-py',
          role: 'source',
        },
      ],
    };

    render(
      <WorkspacePane
        tasks={[multiFileTask]}
        selectedTaskId="task-1"
        onSelectTask={() => {}}
        activeTab="files"
        onTabChange={() => {}}
        selection={{ kind: 'file', path: 'draw_arch.py' }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
      />,
    );

    const activePanel = screen.getByRole('tabpanel', { name: '文件 (3)' });
    expect(within(activePanel).getByTestId('mock-preview-router')).toHaveTextContent('预览：draw_arch.py');
    expect(within(activePanel).getByRole('treeitem', { name: 'draw_arch.py' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const folder = within(activePanel).getByRole('button', { name: '脚本与过程文件' });
    fireEvent.keyDown(folder, { key: 'ArrowLeft' });
    expect(within(activePanel).queryByRole('treeitem', { name: 'draw_arch.py' })).not.toBeInTheDocument();
    fireEvent.keyDown(folder, { key: 'ArrowRight' });
    fireEvent.keyDown(folder, { key: 'ArrowRight' });
    expect(within(activePanel).getByRole('button', { name: 'draw_arch.py' })).toHaveFocus();
  });

  it('displays version badge, draft badge, and triggers modify/rework callbacks from OutputActionBar', async () => {
    const onModifyOutput = vi.fn();
    const draftTask: WorkspaceTaskData = {
      ...sampleTask,
      outputs: [
        {
          ...sampleTask.outputs[0]!,
          id: 'out-draft',
          fileName: 'draft-report.md',
          relativePath: 'outputs/draft-report.md',
          workspacePath: '/home/user/workspace/outputs/draft-report.md',
          contentType: 'text/markdown',
          version: 2,
          deliveryStatus: 'draft',
        },
      ],
    };

    render(
      <WorkspacePane
        tasks={[draftTask]}
        selectedTaskId="task-1"
        onSelectTask={() => {}}
        activeTab="outputs"
        onTabChange={() => {}}
        selection={{ kind: 'output', id: 'out-draft', taskId: sampleTask.taskId, version: 2 }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
        onModifyOutput={onModifyOutput}
      />,
    );

    expect(screen.getByText('v2')).toBeVisible();
    expect(screen.getByText('草稿')).toBeVisible();

    const trigger = screen.getByRole('button', { name: '修改这版' });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: /基于此版继续修改/ }));
    await waitFor(() =>
      expect(onModifyOutput).toHaveBeenCalledWith(expect.objectContaining({ id: 'out-draft', version: 2 }), false),
    );

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: /质量返工重写/ }));
    await waitFor(() =>
      expect(onModifyOutput).toHaveBeenCalledWith(expect.objectContaining({ id: 'out-draft', version: 2 }), true),
    );
  });

  it('adapts article action copy dynamically between default approval and bypass mode without hardcoded approval suffixes', async () => {
    const view = render(
      <WorkspacePane
        tasks={[sampleTask]}
        selectedTaskId="task-1"
        onSelectTask={() => {}}
        activeTab="outputs"
        onTabChange={() => {}}
        selection={{ kind: 'output', id: 'out-html', taskId: sampleTask.taskId, version: 2 }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
        approvalMode="default"
        onArticleAction={() => {}}
      />,
    );

    fireEvent.pointerDown(screen.getByRole('button', { name: '写入文章' }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole('menuitem', { name: /生成新文章/ })).toHaveTextContent('生成后审阅确认');
    expect(screen.getByRole('menuitem', { name: /插入到已有文章/ })).toHaveTextContent('选择目标 · 生成后确认');
    expect(document.body.textContent).not.toContain('（进入审批）');

    view.rerender(
      <WorkspacePane
        tasks={[sampleTask]}
        selectedTaskId="task-1"
        onSelectTask={() => {}}
        activeTab="outputs"
        onTabChange={() => {}}
        selection={{ kind: 'output', id: 'out-html', taskId: sampleTask.taskId, version: 2 }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
        approvalMode="bypass"
        onArticleAction={() => {}}
      />,
    );
    expect(screen.getByRole('menuitem', { name: /生成新文章/ })).toHaveTextContent('Bypass 模式 · 自动写入');
    expect(screen.getByRole('menuitem', { name: /插入到已有文章/ })).toHaveTextContent('选择目标 · Bypass 自动写入');
  });

  it('lazily mounts visited tabs and preserves Files and Subagents state across tab switches', async () => {
    const readDetail = vi.fn(async () => ({
      task: {
        id: 'child-1',
        role: '知识调研',
        goal: '整理关键要点',
        status: 'succeeded' as const,
        iterationCount: 1,
        maxIterations: 8,
        traceVersion: 1,
      },
      steps: [],
      materials: [],
    }));
    const taskWithSubagent: WorkspaceTaskData = {
      ...sampleTask,
      delegatedTasks: [
        {
          id: 'child-1',
          role: '知识调研',
          goal: '整理关键要点',
          status: 'succeeded',
          iterationCount: 1,
          maxIterations: 8,
          traceVersion: 1,
        },
      ],
    };

    function TabPreservationHarness() {
      const [tab, setTab] = useState<WorkspaceTab>('outputs');
      return (
        <WorkspacePane
          tasks={[taskWithSubagent]}
          selectedTaskId="task-1"
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={null}
          onSelectItem={() => {}}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={() => {}}
          readDelegatedTaskDetail={readDetail}
        />
      );
    }

    render(<TabPreservationHarness />);
    // Lazy: Subagents tab has not been visited yet, so no detail request is issued.
    expect(readDetail).not.toHaveBeenCalled();

    // Visit Files tab and collapse a folder in the file tree.
    fireEvent.mouseDown(screen.getByRole('tab', { name: '文件 (2)' }));
    fireEvent.click(screen.getByRole('tab', { name: '文件 (2)' }));
    const filesPanel = screen.getByRole('tabpanel', { name: '文件 (2)' });
    const fileTreeFolder = within(filesPanel).getByRole('button', { name: '输入文件' });
    fireEvent.keyDown(fileTreeFolder, { key: 'ArrowLeft' });
    expect(within(filesPanel).queryByRole('treeitem', { name: 'q3.csv' })).not.toBeInTheDocument();

    // Visit Subagents tab -> loads detail once.
    fireEvent.mouseDown(screen.getByRole('tab', { name: '子任务 (1)' }));
    fireEvent.click(screen.getByRole('tab', { name: '子任务 (1)' }));
    await waitFor(() => expect(readDetail).toHaveBeenCalledTimes(1));

    // Switch back to Outputs, then back to Files and Subagents: neither remounts or refetches.
    fireEvent.mouseDown(screen.getByRole('tab', { name: '产物 (1)' }));
    fireEvent.click(screen.getByRole('tab', { name: '产物 (1)' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: '文件 (2)' }));
    fireEvent.click(screen.getByRole('tab', { name: '文件 (2)' }));
    expect(
      within(screen.getByRole('tabpanel', { name: '文件 (2)' })).queryByRole('treeitem', { name: 'q3.csv' }),
    ).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('tab', { name: '子任务 (1)' }));
    fireEvent.click(screen.getByRole('tab', { name: '子任务 (1)' }));
    expect(readDetail).toHaveBeenCalledTimes(1);
  });

  it('supports 5-tab layout including lazy TraceTab and preserves state across outputs ↔ trace ↔ subagents without remount', async () => {
    const executionItems = vi.fn(async () => ({
      items: [
        {
          id: 'exec-1',
          taskId: 'task-1',
          callId: 'call-exec-1',
          kind: 'tool' as const,
          name: 'read_document',
          displayLabel: '读取文章',
          status: 'completed' as const,
          preview: 'doc-1',
          outputPreview: 'ok',
          durationMillis: 900,
          startedAt: '2026-12-05T10:00:01Z',
          finishedAt: '2026-12-05T10:00:02Z',
          revision: 1,
        },
      ],
    }));
    const readDetail = vi.fn(async () => ({
      task: {
        id: 'child-1',
        role: '知识调研',
        goal: '整理关键要点',
        status: 'succeeded' as const,
        iterationCount: 1,
        maxIterations: 8,
        traceVersion: 1,
      },
      steps: [],
      materials: [],
    }));
    const taskWithTrace: WorkspaceTaskData = {
      ...sampleTask,
      delegatedTasks: [
        {
          id: 'child-1',
          role: '知识调研',
          goal: '整理关键要点',
          status: 'succeeded',
          iterationCount: 1,
          maxIterations: 8,
          traceVersion: 1,
          startedAt: '2026-12-05T10:00:02Z',
          finishedAt: '2026-12-05T10:00:05Z',
        },
      ],
      rawTask: {
        id: 'task-1',
        conversationId: 'conv-1',
        goal: sampleTask.goal,
        goalRevision: 1,
        status: 'completed',
        modelRequests: 2,
        toolCalls: 3,
        activeMillis: 8000,
        historyTurns: 1,
        historyOmitted: 0,
        createdAt: '2026-12-05T10:00:00Z',
        updatedAt: '2026-12-05T10:00:08Z',
        materials: [],
        proposals: [],
        deliveries: [],
        delegatedTasks: [
          {
            id: 'child-1',
            role: '知识调研',
            goal: '整理关键要点',
            status: 'succeeded',
            iterationCount: 1,
            maxIterations: 8,
            traceVersion: 1,
            startedAt: '2026-12-05T10:00:02Z',
            finishedAt: '2026-12-05T10:00:05Z',
          },
        ],
      } as unknown as WorkspaceTaskData['rawTask'],
    };

    function FiveTabHarness() {
      const [tab, setTab] = useState<WorkspaceTab>('outputs');
      const [sel, setSel] = useState<any>(null);
      return (
        <WorkspacePane
          tasks={[taskWithTrace]}
          selectedTaskId="task-1"
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={sel}
          onSelectItem={setSel}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={() => {}}
          executionApi={{ executionItems, executionItem: vi.fn() }}
          readDelegatedTaskDetail={readDetail}
        />
      );
    }

    render(<FiveTabHarness />);
    // Verify 5-tab order: outputs, files, subagents, trace, terminal
    const tabs = within(screen.getByRole('tablist', { name: '右侧视图' })).getAllByRole('tab');
    expect(tabs.map(t => t.getAttribute('aria-label'))).toEqual([
      '产物 (1)',
      '文件 (2)',
      '子任务 (1)',
      '执行过程',
      '终端 (1)',
    ]);
    // Inactive tabs get @max-[560px]:hidden on count suffix when >= 4 tabs visible
    expect(tabs[1]!.querySelector('.\\@max-\\[560px\\]\\:hidden')).not.toBeNull();
    // Lazy: neither trace nor subagents fetched yet
    expect(executionItems).not.toHaveBeenCalled();
    expect(readDetail).not.toHaveBeenCalled();

    // Open 轨迹 tab -> fetches executionItems once
    fireEvent.mouseDown(tabs[3]!);
    fireEvent.click(tabs[3]!);
    await waitFor(() => expect(executionItems).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('读取文章')).toBeVisible();

    // Click subagent span in waterfall -> switches directly to 子任务 tab
    fireEvent.click(screen.getByText('知识调研'));
    await waitFor(() => expect(readDetail).toHaveBeenCalledTimes(1));

    // Switch back to outputs -> trace -> subagents: zero remount of subagents
    fireEvent.mouseDown(tabs[0]!);
    fireEvent.click(tabs[0]!);
    fireEvent.mouseDown(tabs[3]!);
    fireEvent.click(tabs[3]!);
    fireEvent.mouseDown(tabs[2]!);
    fireEvent.click(tabs[2]!);
    expect(readDetail).toHaveBeenCalledTimes(1);
  });
});
