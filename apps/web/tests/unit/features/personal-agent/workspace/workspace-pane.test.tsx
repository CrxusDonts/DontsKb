import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewHost, useReviewHost } from '../../../../../src/features/personal-agent/approval/review-host';
import { WorkspacePane } from '../../../../../src/features/personal-agent/workspace/workspace-pane';
import type { WorkspaceTab, WorkspaceTaskData } from '../../../../../src/features/personal-agent/workspace/workspace-types';

vi.mock('../../../../../src/features/personal-agent/workspace/previewers/preview-router', () => ({
  PreviewRouter: ({ asset, headerMeta }: { asset: { fileName: string }; headerMeta?: React.ReactNode }) => (
    <div data-testid="mock-preview-router">
      <div data-testid="mock-preview-header">{headerMeta}</div>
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
    },
  ],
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
  codeArtifacts: [],
  files: [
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

describe('WorkspacePane and external ReviewHost', () => {
  it('switches across Outputs, Inputs, and Files & Terminal tabs and triggers article writeback', () => {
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
          selection={{ kind: 'output', id: 'out-html' }}
          onSelectItem={() => {}}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={onClose}
          onArticleAction={onArticleAction}
        />
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('mock-preview-router')).toHaveTextContent('预览：chart.html');
    // Sandbox badges moved out of the Outputs header into the Files & Terminal tab
    expect(screen.queryByText('沙箱热保持')).not.toBeInTheDocument();
    expect(screen.queryByText('离线')).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('tab', { name: /输入/ }));
    fireEvent.click(screen.getByRole('tab', { name: /输入/ }));
    expect(screen.getByText('q3.csv')).toBeVisible();

    fireEvent.mouseDown(screen.getByRole('tab', { name: '文件与终端' }));
    fireEvent.click(screen.getByRole('tab', { name: '文件与终端' }));
    expect(screen.getByText('沙箱热保持')).toBeVisible();
    expect(screen.getByText('离线')).toBeVisible();
    expect(screen.getByText('$ python plot.py')).toBeVisible();
    expect(screen.getByText('exit 0')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '收起工作台' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('inlines multi-task switcher with locate button and omits duplicate path when output switcher is shown', () => {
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
        selection={{ kind: 'output', id: 'out-html' }}
        onSelectItem={() => {}}
        activeReviewProposalId={null}
        reviewPortalRef={() => {}}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '定位到对话' }));
    expect(onLocateTask).toHaveBeenCalledWith('task-2');
    // Multi-output switcher shows filename already, so preview headerMeta omits duplicate relativePath
    expect(screen.getByTestId('mock-preview-header')).not.toHaveTextContent('outputs/chart.html');
    expect(screen.getByTestId('mock-preview-header')).toHaveTextContent('4 KB');
  });

  it('portals review into externalHost target and restores focus on Escape without IME interference', async () => {
    function Inner() {
      const host = useReviewHost()!;
      const btnRef = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={btnRef} type="button" onClick={() => host.open('p-1')}>
            查看并确认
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
    const trigger = screen.getByRole('button', { name: '查看并确认' });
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
          ? createPortal(<section aria-label="审阅文章">工作台审阅</section>, host.target)
          : null;
      }
      return (
        <div>
          <button type="button" onClick={() => setReq(prev => ({ id: 'p-2', seq: prev.seq + 1 }))}>
            工作台提案胶囊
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

    const pill = screen.getByRole('button', { name: '工作台提案胶囊' });
    pill.focus();
    fireEvent.click(pill);
    expect(screen.getByRole('region', { name: '审阅文章' })).toBeVisible();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: '审阅文章' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides redundant pill switcher for single deliverable and offers one-click jump when only scratch scripts exist', () => {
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

    function SingleOutputHarness() {
      const [tab, setTab] = useState<WorkspaceTab>('outputs');
      return (
        <WorkspacePane
          tasks={[sampleTask]}
          selectedTaskId="task-1"
          onSelectTask={() => {}}
          activeTab={tab}
          onTabChange={setTab}
          selection={{ kind: 'output', id: 'out-html' }}
          onSelectItem={() => {}}
          activeReviewProposalId={null}
          reviewPortalRef={() => {}}
          onClose={() => {}}
        />
      );
    }

    const first = render(<SingleOutputHarness />);
    expect(screen.queryByRole('tablist', { name: '产物列表' })).not.toBeInTheDocument();
    first.unmount();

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
    expect(screen.getByText('本次任务暂无交付产物')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '查看工作区脚本与文件' }));
    expect(screen.getByText('$ python plot.py')).toBeVisible();
  });

  it('renders typed material card items and expandable raw text in InputsTab without JSON guessing', async () => {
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
        summary: '工作台输入摘要',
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

    function InputsHarness() {
      const [tab, setTab] = useState<WorkspaceTab>('inputs');
      return (
        <WorkspacePane
          tasks={[{ ...sampleTask, inputAssets: [], materials: [webMaterial] }]}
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

    render(<InputsHarness />);
    expect(await screen.findByText('工作台输入摘要')).toBeVisible();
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

    const activePanel = screen.getByRole('tabpanel', { name: '文件与终端' });
    expect(within(activePanel).getByTestId('mock-preview-router')).toHaveTextContent('预览：draw_arch.py');
    expect(within(activePanel).getByRole('button', { name: 'draw_arch.py' })).toHaveAttribute('aria-current', 'true');
  });
});
