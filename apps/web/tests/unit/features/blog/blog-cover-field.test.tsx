import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { AssetApi, AssetMetadata } from '../../../../src/features/assets/asset-api';
import { BlogCoverField } from '../../../../src/features/blog/blog-cover-field';

vi.mock('../../../../src/features/blog/blog-cover-pond', () => ({}));
vi.mock('../../../../src/features/blog/publication-summary', () => ({
  PublicationCover: ({ assetId }: { assetId: string }) => <img alt={assetId} />,
}));
vi.mock('../../../../src/features/blog/blog-cover-file', () => ({
  coverImageTypes: ['image/png'],
  blogCoverFile: async (file: File) => file,
}));

function paste(file: File) {
  fireEvent.paste(screen.getByRole('region', { name: '文章封面' }), { clipboardData: { files: [file] } });
}

it('reuses the same operation and allocated asset id after a failed transfer', async () => {
  const upload = vi
    .fn<AssetApi['upload']>()
    .mockImplementationOnce(async (_file, _signal, options) => {
      await options?.onUploadStarted?.('reserved');
      throw new Error('上传失败');
    })
    .mockResolvedValue({ id: 'reserved' } as AssetMetadata);
  const onChange = vi.fn();
  render(<BlogCoverField assetId="old" assets={{ upload }} disabled={false} onBusy={vi.fn()} onChange={onChange} />);
  paste(new File(['abc'], 'cover.png', { type: 'image/png' }));
  const retry = await screen.findByRole('button', { name: '重试上传' });
  expect(screen.getByRole('img', { name: 'old' })).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(onChange).toHaveBeenCalledWith('reserved'));
  expect(upload.mock.calls[1]?.[2]).toMatchObject({
    operationId: upload.mock.calls[0]?.[2]?.operationId,
    resumeAssetId: 'reserved',
  });
});
it('ignores input while disabled and discards a late completion after leaving the article', async () => {
  let resolve!: (asset: AssetMetadata) => void;
  const upload = vi.fn<AssetApi['upload']>().mockReturnValue(
    new Promise(done => {
      resolve = done;
    }),
  );
  const onChange = vi.fn();
  const props = { assetId: null, assets: { upload }, onBusy: vi.fn(), onChange };
  const view = render(<BlogCoverField {...props} disabled />);
  const file = new File(['abc'], 'cover.png', { type: 'image/png' });
  paste(file);
  expect(upload).not.toHaveBeenCalled();
  view.rerender(<BlogCoverField {...props} disabled={false} />);
  paste(file);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  view.unmount();
  expect(upload.mock.calls[0]?.[1]?.aborted).toBe(true);
  await act(async () => resolve({ id: 'late' } as AssetMetadata));
  expect(onChange).not.toHaveBeenCalled();
});
