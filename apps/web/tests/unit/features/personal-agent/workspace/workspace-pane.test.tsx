import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewHost, useReviewHost } from '../../../../../src/features/personal-agent/approval/review-host';
import { WorkspacePane } from '../../../../../src/features/personal-agent/workspace/workspace-pane';
import type { WorkspaceTab, WorkspaceTaskData } from '../../../../../src/features/personal-agent/workspace/workspace-types';

vi.mock('../../../../../src/features/personal-agent/workspace/previewers/preview-router', () => ({
  PreviewRouter: ({ asset }: { asset: { fileName: string } }) => (
    <div data-testid="mock-preview-router">预览：{asset.fileName}</div>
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
    expect(screen.getByText('沙箱热保持')).toBeVisible();
    expect(screen.getByText('离线')).toBeVisible();

    fireEvent.mouseDown(screen.getByRole('tab', { name: /输入/ }));
    fireEvent.click(screen.getByRole('tab', { name: /输入/ }));
    expect(screen.getByText('q3.csv')).toBeVisible();

    fireEvent.mouseDown(screen.getByRole('tab', { name: '文件与终端' }));
    fireEvent.click(screen.getByRole('tab', { name: '文件与终端' }));
    expect(screen.getByText('$ python plot.py')).toBeVisible();
    expect(screen.getByText('exit 0')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '收起工作台' }));
    expect(onClose).toHaveBeenCalledTimes(1);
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
});
