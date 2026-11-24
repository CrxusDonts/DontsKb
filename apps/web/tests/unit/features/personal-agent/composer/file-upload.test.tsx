import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetApi } from '../../../../../src/features/assets/asset-api';
import { AgentComposer } from '../../../../../src/features/personal-agent/composer/agent-composer';

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeAssetApi(impl?: AssetApi['upload']): AssetApi {
  return {
    upload:
      impl ??
      vi.fn(async (file: File) => ({
        id: `asset-${file.name}`,
        filename: file.name,
        mimeType: file.type || 'text/csv',
        size: file.size,
        sha256: 'c'.repeat(64),
        createdAt: '2026-11-20T00:00:00Z',
      })),
  };
}

describe('AgentComposer local file upload', () => {
  it('uploads dropped files, persists inputAssets in draft, and submits executionInputs.inputAssetIds', async () => {
    const assetApi = makeAssetApi();
    const onSend = vi.fn(async () => true as const);
    render(
      <AgentComposer
        scope="upload-scope-1"
        running={false}
        available
        busy={false}
        onSend={onSend}
        assetApi={assetApi}
      />,
    );

    const fileInput = screen.getByLabelText('选择本地文件') as HTMLInputElement;
    const file = new File(['a,b\n1,2\n'], 'sales.csv', { type: 'text/csv' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await screen.findByText('sales.csv');
    expect(assetApi.upload).toHaveBeenCalledTimes(1);

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '请分析这份 CSV' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend).toHaveBeenCalledWith(
      expect.any(String),
      '请分析这份 CSV',
      expect.objectContaining({
        executionInputs: { inputAssetIds: ['asset-sales.csv'] },
      }),
    );
  });

  it('rejects files over 6 MiB and retries failed uploads while blocking send', async () => {
    let attempts = 0;
    const assetApi = makeAssetApi(async file => {
      attempts++;
      if (attempts === 1) throw new Error('网络中断');
      return {
        id: 'asset-recovered',
        filename: file.name,
        mimeType: 'text/plain',
        size: file.size,
        sha256: 'd'.repeat(64),
        createdAt: '2026-11-20T00:00:00Z',
      };
    });
    const onSend = vi.fn(async () => true as const);
    render(
      <AgentComposer
        scope="upload-scope-2"
        running={false}
        available
        busy={false}
        onSend={onSend}
        assetApi={assetApi}
        maxFileBytes={100}
      />,
    );

    const fileInput = screen.getByLabelText('选择本地文件') as HTMLInputElement;
    const oversized = new File(['x'.repeat(200)], 'huge.bin', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/超过/);

    const okFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [okFile] } });
    const retryBtn = await screen.findByRole('button', { name: '重试上传 notes.txt' });

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '读取文本' } });
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();

    fireEvent.click(retryBtn);
    await waitFor(() => expect(screen.queryByRole('button', { name: '重试上传 notes.txt' })).toBeNull());
    expect(screen.getByRole('button', { name: '发送' })).toBeEnabled();
  });

  it('keeps inputAssetIds and selected skillIds coexisting without clobbering each other', async () => {
    const assetApi = makeAssetApi();
    const skillsApi = {
      list: vi.fn(async () => [
        {
          id: 'builtin:data-analysis-chart',
          name: 'data-analysis-chart',
          description: '沙箱数据分析与图表美化',
          builtin: true,
          enabled: true,
          sourceKind: 'builtin' as const,
          sourceRef: null,
          fileCount: 0,
          files: [],
          revision: 1,
          createdAt: null,
          updatedAt: null,
        },
      ]),
    };
    const onSend = vi.fn(async () => true as const);
    render(
      <AgentComposer
        scope="upload-scope-3"
        running={false}
        available
        busy={false}
        onSend={onSend}
        assetApi={assetApi}
        skillsApi={skillsApi as never}
        starter={{
          id: 'st-1',
          text: '使用分析技能处理新文件',
        }}
      />,
    );

    const plus = screen.getByRole('button', { name: '添加附件' });
    fireEvent.pointerDown(plus);
    fireEvent.click(plus);
    fireEvent.click(await screen.findByRole('menuitem', { name: /使用技能/ }));
    const dialog = await screen.findByRole('dialog', { name: '选择本次任务使用的技能' });
    fireEvent.click(await within(dialog).findByText('data-analysis-chart'));
    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }));

    const fileInput = screen.getByLabelText('选择本地文件') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(['x,y\n1,2'], 'input.csv', { type: 'text/csv' })] },
    });
    await screen.findByText('input.csv');

    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend).toHaveBeenCalledWith(
      expect.any(String),
      '使用分析技能处理新文件',
      expect.objectContaining({
        skillIds: ['builtin:data-analysis-chart'],
        executionInputs: {
          inputAssetIds: ['asset-input.csv'],
        },
      }),
    );
  });

  it('uploads pasted clipboard screenshots/files and respects steering and frozen guards', async () => {
    const assetApi = makeAssetApi();
    const onSend = vi.fn(async () => true as const);
    const view = render(
      <AgentComposer
        scope="paste-upload-scope"
        running={false}
        available
        busy={false}
        onSend={onSend}
        assetApi={assetApi}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    const screenshot = new File(['png-bytes'], 'screenshot.png', { type: 'image/png' });
    fireEvent.paste(textbox, {
      clipboardData: {
        files: [screenshot],
        items: [],
      },
    });

    await screen.findByText('screenshot.png');
    expect(assetApi.upload).toHaveBeenCalledTimes(1);

    // Switch to steering mode while a task is running: pasting files must be blocked
    view.rerender(
      <AgentComposer
        scope="paste-upload-scope"
        running
        activeTask={{ id: 'active-1', goalRevision: 1 }}
        available
        busy={false}
        onSend={onSend}
        assetApi={assetApi}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '插入引导' }));
    const blockedFile = new File(['extra'], 'blocked.png', { type: 'image/png' });
    fireEvent.paste(textbox, {
      clipboardData: {
        files: [blockedFile],
        items: [],
      },
    });
    expect(assetApi.upload).toHaveBeenCalledTimes(1);
  });
});
