import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AssetContentProvider,
  createAssetContent,
  useProtectedImage,
} from '../../../../src/features/assets/asset-content';
import type { AuthEvent } from '../../../../src/features/auth/auth-session';

function TestImage({ assetId, label }: { assetId: string; label: string }) {
  const image = useProtectedImage(assetId);
  if (image.error) {
    return (
      <div>
        <span role="alert">{image.error}</span>
        <button type="button" onClick={image.retry}>
          重试 {label}
        </button>
      </div>
    );
  }
  if (!image.url) {
    return <div data-placeholder={label}>placeholder</div>;
  }
  return <img alt={label} src={image.url} onError={() => image.onError(image.version)} />;
}

function createHarness(options: { initialScope?: string | null; imageCacheLimit?: number } = {}) {
  let scope: string | null = options.initialScope === undefined ? 'session-alice' : options.initialScope;
  let seq = 0;
  const activeUrls = new Map<string, Blob>();
  const revokedUrls: string[] = [];
  const listeners = new Set<(event: AuthEvent) => void>();

  const imageSource = vi.fn(
    async (assetId: string, _signal: AbortSignal, _refresh?: boolean) =>
      new Blob([`${scope}:${assetId}`], { type: 'image/png' }),
  );

  const client = createAssetContent({
    access: {
      load: async (assetId, signal) => imageSource(assetId, signal),
      imageSource,
    },
    fetch: vi.fn(),
    createObjectURL: blob => {
      const url = `blob:cached-${++seq}`;
      activeUrls.set(url, blob);
      return url;
    },
    revokeObjectURL: url => {
      activeUrls.delete(url);
      revokedUrls.push(url);
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSessionScope: () => scope,
    ...(options.imageCacheLimit === undefined ? {} : { imageCacheLimit: options.imageCacheLimit }),
  });

  return {
    client,
    imageSource,
    activeUrls,
    revokedUrls,
    setScope(next: string | null) {
      scope = next;
    },
    emit(event: AuthEvent) {
      for (const listener of Array.from(listeners)) listener(event);
    },
  };
}

describe('account-scoped protected image cache', () => {
  it('deduplicates concurrent loads and renders remounted images synchronously without placeholder flash', async () => {
    const harness = createHarness();

    const first = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="cover-1" label="card-cover" />
        <TestImage assetId="cover-1" label="detail-cover" />
      </AssetContentProvider>,
    );

    const cardImg = await screen.findByRole('img', { name: 'card-cover' });
    const detailImg = await screen.findByRole('img', { name: 'detail-cover' });
    expect(cardImg).toHaveAttribute('src', 'blob:cached-1');
    expect(detailImg).toHaveAttribute('src', 'blob:cached-1');
    expect(harness.imageSource).toHaveBeenCalledTimes(1);

    // Unmounting both keeps the cached object URL alive for the active account.
    first.unmount();
    expect(harness.revokedUrls).toEqual([]);
    expect(harness.activeUrls.size).toBe(1);

    // Remounting renders <img> synchronously on the very first paint (no placeholder, no extra fetch).
    const remounted = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="cover-1" label="remounted-cover" />
      </AssetContentProvider>,
    );
    expect(remounted.container.querySelector('[data-placeholder]')).toBeNull();
    expect(screen.getByRole('img', { name: 'remounted-cover' })).toHaveAttribute('src', 'blob:cached-1');
    expect(harness.imageSource).toHaveBeenCalledTimes(1);

    remounted.unmount();
    harness.client.dispose();
  });

  it('enforces bounded LRU eviction without revoking actively mounted images', async () => {
    const harness = createHarness({ imageCacheLimit: 2 });

    const a = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="asset-a" label="a" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'a' })).toHaveAttribute('src', 'blob:cached-1');
    a.unmount();

    const b = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="asset-b" label="b" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'b' })).toHaveAttribute('src', 'blob:cached-2');
    b.unmount();

    // Touch asset-a so asset-b becomes least-recently-used.
    expect(harness.client.peekImage('asset-a')).toBe('blob:cached-1');

    // Loading asset-c evicts asset-b (unpinned LRU), keeping asset-a and asset-c.
    const c = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="asset-c" label="c" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'c' })).toHaveAttribute('src', 'blob:cached-3');
    expect(harness.revokedUrls).toEqual(['blob:cached-2']);
    expect(harness.client.peekImage('asset-a')).toBe('blob:cached-1');

    // Mount asset-a (now both asset-a and asset-c are pinned) and load asset-d -> neither pinned image is revoked.
    const pinnedA = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="asset-a" label="a-pinned" />
      </AssetContentProvider>,
    );
    const d = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="asset-d" label="d" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'd' })).toHaveAttribute('src', 'blob:cached-4');
    expect(harness.revokedUrls).toEqual(['blob:cached-2']);

    // Unmounting pinned asset-c releases its pin and immediately trims the cache back to limit=2.
    c.unmount();
    expect(harness.revokedUrls).toEqual(['blob:cached-2', 'blob:cached-3']);

    pinnedA.unmount();
    d.unmount();
    harness.client.dispose();
  });

  it('revokes all cached object URLs on sign-out and isolates accounts across session switches', async () => {
    const harness = createHarness({ initialScope: 'session-alice' });

    const aliceView = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="private-1" label="alice-img" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'alice-img' })).toHaveAttribute('src', 'blob:cached-1');

    // Logout immediately revokes the cached URL and clears mounted images.
    act(() => {
      harness.setScope(null);
      harness.emit('signed-out');
    });
    await waitFor(() => expect(screen.queryByRole('img', { name: 'alice-img' })).not.toBeInTheDocument());
    expect(harness.revokedUrls).toEqual(['blob:cached-1']);
    expect(harness.activeUrls.size).toBe(0);
    expect(harness.client.peekImage('private-1')).toBeUndefined();
    aliceView.unmount();

    // Sign in as Alice again, cache an image, then switch directly to Bob's session scope.
    harness.setScope('session-alice-2');
    harness.emit('signed-in');
    const aliceAgain = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="private-1" label="alice-2" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'alice-2' })).toHaveAttribute('src', 'blob:cached-2');
    aliceAgain.unmount();

    // Even if scope changes before an event is emitted, syncScope purges Alice's blob URL and never leaks it to Bob.
    harness.setScope('session-bob');
    expect(harness.client.peekImage('private-1')).toBeUndefined();
    expect(harness.revokedUrls).toEqual(['blob:cached-1', 'blob:cached-2']);

    const bobView = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="private-1" label="bob-img" />
      </AssetContentProvider>,
    );
    expect(await screen.findByRole('img', { name: 'bob-img' })).toHaveAttribute('src', 'blob:cached-3');
    expect(harness.imageSource).toHaveBeenCalledTimes(3);

    bobView.unmount();
    harness.client.dispose();
  });

  it('aborts in-flight cached fetches on logout without creating late object URLs', async () => {
    let resolveBlob!: (blob: Blob) => void;
    let capturedSignal: AbortSignal | undefined;
    const listeners = new Set<(event: AuthEvent) => void>();
    let scope: string | null = 'session-alice';
    const createObjectURL = vi.fn(() => 'blob:late');

    const client = createAssetContent({
      access: {
        load: vi.fn(),
        imageSource: async (_assetId, signal) => {
          capturedSignal = signal;
          return new Promise<Blob>(resolve => {
            resolveBlob = resolve;
          });
        },
      },
      fetch: vi.fn(),
      createObjectURL,
      revokeObjectURL: vi.fn(),
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSessionScope: () => scope,
    });

    const view = render(
      <AssetContentProvider value={client}>
        <TestImage assetId="slow-1" label="slow" />
      </AssetContentProvider>,
    );
    expect(view.container.querySelector('[data-placeholder="slow"]')).not.toBeNull();

    act(() => {
      scope = null;
      for (const listener of listeners) listener('signed-out');
    });
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      resolveBlob(new Blob(['late'], { type: 'image/png' }));
    });
    expect(createObjectURL).not.toHaveBeenCalled();

    view.unmount();
    client.dispose();
  });

  it('evicts a cached blob URL when img onError fires and fetches fresh bytes on manual retry', async () => {
    const harness = createHarness();
    const view = render(
      <AssetContentProvider value={harness.client}>
        <TestImage assetId="flaky-1" label="flaky" />
      </AssetContentProvider>,
    );

    const img = await screen.findByRole('img', { name: 'flaky' });
    expect(img).toHaveAttribute('src', 'blob:cached-1');

    fireEvent.error(img);
    expect(await screen.findByRole('alert')).toHaveTextContent('无法加载图片');
    expect(harness.revokedUrls).toEqual(['blob:cached-1']);
    expect(harness.client.peekImage('flaky-1')).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: '重试 flaky' }));
    expect(await screen.findByRole('img', { name: 'flaky' })).toHaveAttribute('src', 'blob:cached-2');
    expect(harness.imageSource).toHaveBeenCalledTimes(2);

    view.unmount();
    harness.client.dispose();
  });
});
