import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AssetUploadOptions } from '../../../../src/features/assets/asset-api';
import { HtmlDialog } from '../../../../src/features/html/html-dialog';
import { getHtmlDraftAccount } from '../../../../src/features/html/html-draft-account';
import { HtmlDraftStore } from '../../../../src/features/html/html-draft-store';

vi.mock('../../../../src/features/html/html-draft-account', () => ({ getHtmlDraftAccount: vi.fn() }));
const asset = {
  id: '00000000-0000-4000-8000-000000000001',
  filename: 'content.html',
  mimeType: 'text/html',
  size: 14,
  sha256: 'fixture',
  createdAt: '2026-10-05T00:00:00Z',
};
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
async function openCodeInput() {
  const field = await screen.findByLabelText('HTML 代码');
  if (!field.hasAttribute('disabled')) {
    const opener =
      screen.queryByRole('button', { name: '粘贴代码' }) ?? screen.queryByRole('button', { name: '编辑源码' });
    if (opener) fireEvent.click(opener);
  }
  return field;
}
it('uploads the latest source only after submitting, retains a failed draft and recovers on reopen', async () => {
  const repository = new HtmlDraftStore('html-dialog-' + crypto.randomUUID());
  const upload = vi.fn().mockRejectedValueOnce(new Error('网络不可用')).mockResolvedValueOnce(asset);
  const saved = vi.fn(),
    close = vi.fn();
  const props = {
    draftKey: 'workspace:page:insert',
    assetApi: { upload },
    store: repository,
    onSubmit: saved,
    onClose: close,
  };
  const result = render(<HtmlDialog {...props} />);
  const input = await openCodeInput();
  expect(screen.getByRole('button', { name: '插入文章' })).toBeDisabled();
  fireEvent.change(input, { target: { value: '<h1>最新内容</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '我的报告' } });
  expect(upload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  expect(await screen.findByText('网络不可用')).toBeVisible();
  expect(saved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '关闭 HTML 窗口' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  result.unmount();
  render(<HtmlDialog {...props} />);
  await openCodeInput();
  expect(await screen.findByDisplayValue('<h1>最新内容</h1>')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() =>
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({ assetId: asset.id, title: '我的报告', externalResources: true, mimeType: 'text/html' }),
      expect.any(Object),
    ),
  );
  expect(await repository.get(props.draftKey)).toBeUndefined();
});
it('does not publish a completed upload after the dialog is unmounted', async () => {
  let complete!: (value: typeof asset) => void;
  const upload = () =>
    new Promise<typeof asset>(resolve => {
      complete = resolve;
    });
  const saved = vi.fn();
  const result = render(
    <HtmlDialog
      draftKey={'late:' + crypto.randomUUID()}
      assetApi={{ upload }}
      store={new HtmlDraftStore('late-' + crypto.randomUUID())}
      onSubmit={saved}
      onClose={() => {}}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>旧文章</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '旧文章' } });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '正在上传…' })).toBeDisabled());
  result.unmount();
  await act(async () => {
    complete(asset);
  });
  expect(saved).not.toHaveBeenCalled();
});

it('persists the confirmed asset before submission and reuses it after a save failure', async () => {
  const repository = new HtmlDraftStore('prepared-' + crypto.randomUUID());
  const upload = vi.fn().mockResolvedValue(asset);
  const saved = vi.fn(async (_attrs, draft) => {
    expect((await repository.get(draft.key))?.prepared?.asset.id).toBe(asset.id);
    if (saved.mock.calls.length === 1) throw new Error('文章保存失败');
  });
  render(
    <HtmlDialog draftKey="prepared" assetApi={{ upload }} store={repository} onSubmit={saved} onClose={() => {}} />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>保存重试</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '保存重试' } });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  expect(await screen.findByText('文章保存失败')).toBeVisible();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: '补充说明' } });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(upload).toHaveBeenCalledTimes(1);
  expect(saved.mock.calls[1]![0]).toMatchObject({ caption: '补充说明' });
});

it('keeps the dialog open when local persistence fails and never uploads an unpersisted draft', async () => {
  const upload = vi.fn();
  const close = vi.fn();
  const repository = {
    get: async () => undefined,
    put: async () => {
      throw new Error('本地存储不可用');
    },
    delete: async () => true,
  };
  render(
    <HtmlDialog
      draftKey="persist-failed"
      assetApi={{ upload }}
      store={repository}
      onSubmit={() => {}}
      onClose={close}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>仍需保留</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '仍需保留' } });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  expect(await screen.findByText('本地存储不可用')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭 HTML 窗口' }));
  await waitFor(() => expect(screen.getByLabelText('HTML 代码')).toHaveValue('<h1>仍需保留</h1>'));
  expect(close).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
});

it('does not overwrite a future-version draft when the initial read fails', async () => {
  const put = vi.fn();
  const repository = {
    get: async () => {
      throw new Error('较新版本草稿已保留');
    },
    put,
    delete: async () => true,
  };
  render(
    <HtmlDialog
      draftKey="future"
      assetApi={{ upload: vi.fn() }}
      store={repository}
      onSubmit={() => {}}
      onClose={() => {}}
    />,
  );
  expect(await screen.findByText('较新版本草稿已保留')).toBeVisible();
  expect(screen.getByLabelText('HTML 代码')).toBeDisabled();
  expect(screen.getByRole('button', { name: '插入文章' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '关闭 HTML 窗口' }));
  await act(async () => {});
  expect(put).not.toHaveBeenCalled();
});

it('preserves original UTF-8 bytes and rejects a failed file selection before accepting old input again', async () => {
  const repository = new HtmlDraftStore('bytes-' + crypto.randomUUID());
  const upload = vi.fn().mockResolvedValue(asset);
  render(
    <HtmlDialog draftKey="bytes" assetApi={{ upload }} store={repository} onSubmit={() => {}} onClose={() => {}} />,
  );
  await openCodeInput();
  fireEvent.click(screen.getByRole('button', { name: '选择文件' }));
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('<h1>原文件</h1>')]);
  const file = new File([bytes], '原文件.html', { type: 'text/html' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
  fireEvent.change(screen.getByLabelText('选择 HTML 文件'), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByLabelText('标题')).toHaveValue('原文件'));
  const stored = await repository.get('bytes');
  expect(Array.from(stored!.bytes)).toEqual(Array.from(bytes));
  const invalid = new File([new Uint8Array([0xc3, 0x28])], 'broken.html', { type: 'text/html' });
  Object.defineProperty(invalid, 'arrayBuffer', { value: async () => new Uint8Array([0xc3, 0x28]).buffer });
  fireEvent.change(screen.getByLabelText('选择 HTML 文件'), { target: { files: [invalid] } });
  expect(await screen.findByText(/无法读取 UTF-8/)).toBeVisible();
  expect(screen.getByRole('button', { name: '插入文章' })).toBeDisabled();
  expect(upload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '编辑源码' }));
  expect(screen.getByLabelText('HTML 代码')).toHaveValue('<h1>原文件</h1>');
  expect(screen.getByRole('button', { name: '插入文章' })).not.toBeDisabled();
});

it('freezes an unknown page creation and retries with the same payload and operation ID', async () => {
  const repository = new HtmlDraftStore('creation-' + crypto.randomUUID());
  const upload = vi.fn();
  const initial = {
    key: 'creation',
    version: 1,
    revision: 'revision',
    sourceRevision: 'source',
    source: '<h1>已确认</h1>',
    bytes: new TextEncoder().encode('<h1>已确认</h1>'),
    filename: 'content.html',
    title: '已确认',
    caption: '',
    height: 420,
    externalResources: true,
    updatedAt: 1,
    creationId: 'old-operation',
    prepared: { sourceRevision: 'source', asset },
  };
  const saved = vi.fn().mockRejectedValueOnce(new Error('创建结果未知')).mockResolvedValue(undefined);
  render(
    <HtmlDialog
      mode="save"
      draftKey="creation"
      initial={initial}
      assetApi={{ upload }}
      store={repository}
      onSubmit={saved}
      onClose={() => {}}
    />,
  );
  await screen.findByDisplayValue('已确认');
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));
  expect(await screen.findByText('创建结果未知')).toBeVisible();
  expect(screen.getByLabelText('说明')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('说明'), { target: { value: '不应创建第二页' } });
  const draft = await repository.get('creation');
  expect(draft?.caption).toBe('');
  expect(draft?.creationId).toBe('old-operation');
  expect(draft?.creationPending).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(saved.mock.calls[1]![1]).toEqual(saved.mock.calls[0]![1]);
  expect(upload).not.toHaveBeenCalled();
});

it('unlocks page creation only after a definitive server rejection', async () => {
  const repository = new HtmlDraftStore('definitive-' + crypto.randomUUID());
  const rejected = Object.assign(new Error('标题被拒绝'), { definitive: true });
  render(
    <HtmlDialog
      mode="save"
      draftKey="definitive"
      assetApi={{ upload: async () => asset }}
      store={repository}
      onSubmit={() => {
        throw rejected;
      }}
      onClose={() => {}}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>修正</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '旧标题' } });
  const oldId = (await repository.get('definitive'))?.creationId;
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));
  expect(await screen.findByText('标题被拒绝')).toBeVisible();
  expect(screen.getByLabelText('标题')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '修正后标题' } });
  await waitFor(async () => {
    const draft = await repository.get('definitive');
    expect(draft?.title).toBe('修正后标题');
    expect(draft?.creationPending).toBeUndefined();
    expect(draft?.creationId).not.toBe(oldId);
    expect(draft?.prepared?.asset.id).toBe(asset.id);
  });
});

it('retains a direct-upload checkpoint and confirms that same asset after an unknown result', async () => {
  const repository = new HtmlDraftStore('checkpoint-' + crypto.randomUUID());
  let attempts = 0;
  const upload = async (
    _file: File,
    _signal?: AbortSignal,
    options?: {
      resumeAssetId?: string;
      onUploadStarted?: (id: string) => Promise<void>;
    },
  ) => {
    attempts += 1;
    if (attempts === 1) {
      await options?.onUploadStarted?.(asset.id);
      throw new Error('上传结果未知');
    }
    if (options?.resumeAssetId !== asset.id) throw new Error('不能新建另一次上传');
    return asset;
  };
  const saved = vi.fn();
  render(
    <HtmlDialog draftKey="checkpoint" assetApi={{ upload }} store={repository} onSubmit={saved} onClose={() => {}} />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>恢复确认</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '恢复确认' } });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  expect(await screen.findByText('上传结果未知')).toBeVisible();
  expect((await repository.get('checkpoint'))?.pendingUpload).toMatchObject({ assetId: asset.id });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(saved.mock.calls[0]![1].pendingUpload).toBeUndefined();
});

it('persists a late prepare checkpoint in the original HTML draft after cancellation', async () => {
  const repository = new HtmlDraftStore('late-checkpoint-' + crypto.randomUUID());
  let prepared!: (assetId: string) => Promise<void>;
  const upload = vi.fn(async (_file: File, _signal?: AbortSignal, options?: AssetUploadOptions) => {
    prepared = options!.onUploadStarted!;
    return new Promise<typeof asset>(() => {});
  });
  const view = render(
    <HtmlDialog
      draftKey="original-owner"
      assetApi={{ upload }}
      store={repository}
      onSubmit={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>保留原草稿</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '保留原草稿' } });
  fireEvent.click(screen.getByRole('button', { name: '插入文章' }));
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  view.unmount();
  render(
    <HtmlDialog
      draftKey="other-owner"
      assetApi={{ upload: vi.fn() }}
      store={repository}
      onSubmit={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>新账号草稿</h1>' } });
  await waitFor(async () => expect((await repository.get('other-owner'))?.source).toBe('<h1>新账号草稿</h1>'));
  await expect(prepared(asset.id)).rejects.toMatchObject({ name: 'AbortError' });
  expect((await repository.get('original-owner'))?.pendingUpload).toEqual(
    expect.objectContaining({ assetId: asset.id }),
  );
  expect((await repository.get('other-owner'))?.pendingUpload).toBeUndefined();
  expect((await repository.get('other-owner'))?.source).toBe('<h1>新账号草稿</h1>');
});

it('keeps another window draft intact when this dialog saves against an older revision', async () => {
  const repository = new HtmlDraftStore('other-window-' + crypto.randomUUID());
  const close = vi.fn();
  render(
    <HtmlDialog
      draftKey="other-window"
      assetApi={{ upload: vi.fn() }}
      store={repository}
      onSubmit={() => {}}
      onClose={close}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>此窗口</h1>' } });
  let first: Awaited<ReturnType<typeof repository.get>>;
  await waitFor(async () => {
    first = await repository.get('other-window');
    expect(first?.source).toBe('<h1>此窗口</h1>');
  });
  await repository.put({ ...first!, revision: 'newer-other-window', source: '<h1>另一窗口</h1>' }, first!.revision);
  fireEvent.change(screen.getByLabelText('HTML 代码'), { target: { value: '<h1>保留此窗口输入</h1>' } });
  expect(await screen.findByText(/另一窗口/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭 HTML 窗口' }));
  await act(async () => {});
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText('HTML 代码')).toHaveValue('<h1>保留此窗口输入</h1>');
  expect((await repository.get('other-window'))?.source).toBe('<h1>另一窗口</h1>');
});

it('retains the pending creation lock when persisting a definitive rejection fails', async () => {
  const repository = new HtmlDraftStore('rejection-storage-' + crypto.randomUUID());
  const persisted = repository.put.bind(repository);
  let rejectWrites = false;
  vi.spyOn(repository, 'put').mockImplementation(async (...args) => {
    if (rejectWrites) throw new Error('拒绝结果无法保存在本地');
    return persisted(...args);
  });
  const saved = vi.fn(async () => {
    rejectWrites = true;
    throw Object.assign(new Error('服务器明确拒绝'), { definitive: true });
  });
  render(
    <HtmlDialog
      mode="save"
      draftKey="rejection-storage"
      assetApi={{ upload: async () => asset }}
      store={repository}
      onSubmit={saved}
      onClose={() => {}}
    />,
  );
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>已提交</h1>' } });
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '已提交' } });
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));
  expect(await screen.findByText('拒绝结果无法保存在本地')).toBeVisible();
  expect(screen.getByLabelText('标题')).toBeDisabled();
  expect((await repository.get('rejection-storage'))?.creationPending).toBe(true);
});

it('restores default HTML drafts only for the authenticated account that wrote them', async () => {
  const key = 'account-scope:' + crypto.randomUUID();
  const close = vi.fn();
  vi.mocked(getHtmlDraftAccount).mockResolvedValue('account-a');
  const props = { draftKey: key, assetApi: { upload: vi.fn() }, onSubmit: vi.fn(), onClose: close };
  let result = render(<HtmlDialog {...props} />);
  fireEvent.change(await openCodeInput(), { target: { value: '<h1>账号 A 私有内容</h1>' } });
  fireEvent.click(screen.getByRole('button', { name: '关闭 HTML 窗口' }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  result.unmount();
  vi.mocked(getHtmlDraftAccount).mockResolvedValue('account-b');
  result = render(<HtmlDialog {...props} />);
  expect(await openCodeInput()).toHaveValue('');
  result.unmount();
  vi.mocked(getHtmlDraftAccount).mockResolvedValue('account-a');
  render(<HtmlDialog {...props} />);
  await openCodeInput();
  expect(await screen.findByDisplayValue('<h1>账号 A 私有内容</h1>')).toBeVisible();
});

it('does not reveal account drafts when identity lookup completes after cancellation', async () => {
  let complete!: (value: string) => void;
  vi.mocked(getHtmlDraftAccount).mockImplementation(
    () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  );
  const close = vi.fn();
  render(<HtmlDialog draftKey="account-late" assetApi={{ upload: vi.fn() }} onSubmit={vi.fn()} onClose={close} />);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(close).toHaveBeenCalledTimes(1);
  await act(async () => complete('account-a'));
  expect(screen.queryByLabelText('HTML 代码')).toBeNull();
});

it.each(['cancel', 'continue'] as const)(
  'preserves the existing draft when the dropped-file conflict is resolved by %s',
  async action => {
    const repository = new HtmlDraftStore('drop-preserve-' + crypto.randomUUID());
    const original = {
      key: 'drop-preserve',
      version: 1 as const,
      revision: 'original-revision',
      sourceRevision: 'original-source',
      source: '<h1>原草稿</h1>',
      bytes: new TextEncoder().encode('<h1>原草稿</h1>'),
      filename: 'original.html',
      title: '原草稿',
      caption: '',
      height: 420,
      externalResources: true,
      updatedAt: Date.now(),
    };
    await repository.put(original, null);
    const incoming = {
      ...original,
      revision: 'incoming-revision',
      sourceRevision: 'incoming-source',
      source: '<h1>新文件</h1>',
      bytes: new TextEncoder().encode('<h1>新文件</h1>'),
      filename: 'incoming.html',
    };
    const close = vi.fn();
    render(
      <HtmlDialog
        draftKey={original.key}
        initial={incoming}
        assetApi={{ upload: vi.fn() }}
        store={repository}
        onSubmit={vi.fn()}
        onClose={close}
      />,
    );
    await screen.findByText('发现未完成草稿');
    expect(screen.getByLabelText('HTML 代码')).toBeDisabled();
    expect(await repository.get(original.key)).toEqual(original);
    fireEvent.click(screen.getByRole('button', { name: action === 'cancel' ? '取消' : '继续草稿' }));
    if (action === 'cancel') await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    else {
      await waitFor(() => expect(screen.getByLabelText('HTML 代码')).toBeEnabled());
      expect(screen.getByLabelText('HTML 代码')).toHaveValue(original.source);
    }
    expect(await repository.get(original.key)).toEqual(original);
  },
);

it('accepts a complete paste, derives its title and previews without uploading or asking for settings', async () => {
  const upload = vi.fn();
  render(
    <HtmlDialog
      draftKey="paste-ux"
      store={new HtmlDraftStore('paste-ux-' + crypto.randomUUID())}
      assetApi={{ upload }}
      onSubmit={() => {}}
      onClose={() => {}}
    />,
  );
  await screen.findByRole('button', { name: '粘贴代码' });
  fireEvent.click(screen.getByRole('button', { name: '粘贴代码' }));
  const source = screen.getByLabelText('HTML 代码');
  fireEvent.paste(source, {
    clipboardData: { getData: () => '```html\n<title>季度 &amp; 复盘</title><h1>报告</h1>\n```' },
  });
  expect(screen.getByLabelText('标题')).toHaveValue('季度 & 复盘');
  expect(screen.getByRole('tabpanel', { name: '预览' })).toBeVisible();
  expect(screen.getByLabelText('加载外部资源')).not.toBeVisible();
  expect(screen.getByRole('button', { name: '插入文章' })).toBeEnabled();
  expect(upload).not.toHaveBeenCalled();
});

it('saves typed HTML with a fallback title and keeps the chosen destination through a retry', async () => {
  const saved = vi.fn().mockRejectedValueOnce(new Error('响应待确认')).mockResolvedValue(undefined);
  const upload = vi.fn().mockResolvedValue(asset);
  render(
    <HtmlDialog
      mode="save"
      draftKey="destination-ux"
      store={new HtmlDraftStore('destination-ux-' + crypto.randomUUID())}
      destinations={[{ id: 'parent', title: '项目笔记' }]}
      assetApi={{ upload }}
      onSubmit={saved}
      onClose={() => {}}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: '粘贴代码' }));
  fireEvent.change(screen.getByLabelText('HTML 代码'), { target: { value: '<h1>报告</h1>' } });
  await userEvent.click(screen.getByRole('combobox', { name: '保存到' }));
  fireEvent.click(await screen.findByRole('option', { name: '项目笔记' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));
  expect(await screen.findByText('响应待确认')).toBeVisible();
  expect(screen.getByLabelText('保存到')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '保存并打开' }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(saved.mock.calls[1]![1]).toMatchObject({ parentId: 'parent', title: 'HTML 内容' });
  expect(saved.mock.calls[0]![1].creationId).toBe(saved.mock.calls[1]![1].creationId);
  expect(upload).toHaveBeenCalledTimes(1);
});

it('updates an automatic title after recovering a draft but preserves a manually chosen name on replacement', async () => {
  const repository = new HtmlDraftStore('title-origin-' + crypto.randomUUID());
  const props = {
    draftKey: 'title-origin',
    store: repository,
    assetApi: { upload: vi.fn() },
    onSubmit: () => {},
    onClose: vi.fn(),
  };
  const choose = async (title: string) => {
    const bytes = new TextEncoder().encode(`<title>${title}</title><h1>内容</h1>`);
    const file = new File([bytes], title + '.html', { type: 'text/html' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
    fireEvent.change(screen.getByLabelText('选择 HTML 文件'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText('选择 HTML 文件')).toBeEnabled());
  };
  const view = render(<HtmlDialog {...props} />);
  await screen.findByRole('button', { name: '选择文件' });
  await choose('第一份');
  expect(screen.getByLabelText('标题')).toHaveValue('第一份');
  fireEvent.click(screen.getByRole('button', { name: '关闭 HTML 窗口' }));
  await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  view.unmount();
  render(<HtmlDialog {...props} />);
  await screen.findByDisplayValue('第一份');
  await choose('第二份');
  expect(screen.getByLabelText('标题')).toHaveValue('第二份');
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '我的名字' } });
  await choose('第三份');
  expect(screen.getByLabelText('标题')).toHaveValue('我的名字');
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '编辑源码' }));
  fireEvent.click(screen.getByRole('button', { name: '更新预览' }));
  await choose('第四份');
  expect(screen.getByLabelText('标题')).toHaveValue('第四份');
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '' } });
  await choose('第五份');
  await choose('第六份');
  expect(screen.getByLabelText('标题')).toHaveValue('第六份');
});

it('exposes source and preview tabs without losing unsaved source', async () => {
  const repository = new HtmlDraftStore('html-tabs-' + crypto.randomUUID());
  render(
    <HtmlDialog
      draftKey="media-tabs"
      store={repository}
      assetApi={{ upload: vi.fn() }}
      onSubmit={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const source = await openCodeInput();
  fireEvent.change(source, { target: { value: '<h1>媒体预览</h1>' } });
  fireEvent.click(screen.getByRole('button', { name: '查看效果' }));
  expect(screen.getByRole('tab', { name: '预览', selected: true })).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: '源码' }));
  expect(screen.getByLabelText('HTML 代码')).toHaveValue('<h1>媒体预览</h1>');
  expect(screen.getByRole('dialog', { name: '插入 HTML' })).toHaveAttribute('data-slot', 'dialog-content');
});
