// @vitest-environment jsdom
import { createEditorExtensions } from '@dontskb/editor';
import { Editor } from '@tiptap/react';
import { waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AssetApi, AssetMetadata } from '../../../../src/features/assets/asset-api';
import { AssetUploadController } from '../../../../src/features/assets/asset-upload-controller';
import {
  createAssetUploadExtension,
  removeAssetUpload,
  retryAssetUpload,
  startAssetUpload,
} from '../../../../src/features/editor/insertion/asset-upload-extension';

const metadata: AssetMetadata = {
  id: '11111111-1111-4111-8111-111111111111',
  filename: 'diagram.png',
  mimeType: 'image/png',
  size: 7,
  sha256: 'asset-sha',
  createdAt: '2026-09-05T00:00:00.000Z',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createTestEditor(controller: AssetUploadController) {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: [...createEditorExtensions(), createAssetUploadExtension(controller)],
    content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'paragraph-block' } }] },
  });
  return editor;
}

const editors: Editor[] = [];

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('asset upload editor integration', () => {
  it('maps a transient placeholder while typing and inserts only stable metadata on success', async () => {
    const pending = deferred<AssetMetadata>();
    const controller = new AssetUploadController(
      { upload: () => pending.promise },
      {
        createObjectURL: () => 'blob:preview',
        revokeObjectURL: vi.fn(),
      },
    );
    const editor = createTestEditor(controller);
    editors.push(editor);

    startAssetUpload(editor, controller, new File(['diagram'], 'diagram.png', { type: 'image/png' }), 'image');
    expect(document.querySelector('[role="status"][aria-label="图片上传状态"]')).toHaveTextContent('上传中');
    expect(JSON.stringify(editor.getJSON())).not.toContain('blob:');
    expect(JSON.stringify(editor.getJSON())).not.toContain('uploading');

    editor.commands.insertContent('upload 后继续输入');
    const textSelectionBeforeCompletion = editor.state.selection.from;
    pending.resolve(metadata);

    await waitFor(() => expect(editor.getJSON().content?.[0]?.type).toBe('assetImage'));
    expect(editor.getJSON().content?.[0]?.attrs).toEqual({
      blockId: expect.any(String),
      widthPercent: 100,
      blockHeight: null,
      alignment: 'left',
      assetId: metadata.id,
      filename: metadata.filename,
      mimeType: metadata.mimeType,
      size: metadata.size,
      alt: '',
    });
    expect(editor.getText()).toContain('upload 后继续输入');
    expect(editor.state.selection.$from.parent.isTextblock).toBe(true);
    expect(editor.state.selection.from).toBeGreaterThan(textSelectionBeforeCompletion);
    expect(JSON.stringify(editor.getJSON())).not.toContain('blob:');
  });

  it('exposes retry and removal without letting a removed upload reappear', async () => {
    const first = deferred<AssetMetadata>();
    const second = deferred<AssetMetadata>();
    const upload = vi.fn<AssetApi['upload']>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const controller = new AssetUploadController(
      { upload },
      {
        createObjectURL: () => 'blob:preview',
        revokeObjectURL: vi.fn(),
      },
    );
    const editor = createTestEditor(controller);
    editors.push(editor);

    const firstId = startAssetUpload(editor, controller, new File(['bad'], 'bad.png', { type: 'image/png' }), 'image');
    first.reject(new Error('offline'));
    await waitFor(() => expect(document.querySelector('[aria-label="重试上传"]')).not.toBeNull());
    expect(retryAssetUpload(editor, controller, firstId)).toBe(true);
    expect(document.querySelector('[role="status"][aria-label="图片上传状态"]')).toHaveTextContent('上传中');

    expect(removeAssetUpload(editor, controller, firstId)).toBe(true);
    second.resolve(metadata);
    await Promise.resolve();
    await Promise.resolve();

    expect(editor.getJSON().content?.some(node => node.type === 'assetImage')).toBe(false);
    expect(document.querySelector('[role="status"][aria-label="图片上传状态"]')).toBeNull();
  });
});
