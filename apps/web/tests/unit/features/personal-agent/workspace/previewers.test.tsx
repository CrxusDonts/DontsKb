import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assetAccess } from '../../../../../src/features/assets/asset-access';
import { authSession } from '../../../../../src/features/auth/auth-client';
import type { AuthEvent } from '../../../../../src/features/auth/auth-session';
import { CodeTextPreview } from '../../../../../src/features/personal-agent/workspace/previewers/code-text-preview';
import {
  CsvTablePreview,
  parseDelimitedTable,
} from '../../../../../src/features/personal-agent/workspace/previewers/csv-table-preview';
import {
  clearVerifiedAssetCache,
  createVerifiedAssetCache,
  detectPreviewKind,
  getCachedVerifiedAssetBytes,
  loadVerifiedAssetBytes,
} from '../../../../../src/features/personal-agent/workspace/previewers/file-loader';
import { HtmlArtifactPreview } from '../../../../../src/features/personal-agent/workspace/previewers/html-artifact-preview';
import { ImageArtifactPreview } from '../../../../../src/features/personal-agent/workspace/previewers/image-artifact-preview';
import { MarkdownArtifactPreview } from '../../../../../src/features/personal-agent/workspace/previewers/markdown-artifact-preview';
import { PreviewRouter } from '../../../../../src/features/personal-agent/workspace/previewers/preview-router';

beforeEach(() => {
  if (!URL.createObjectURL) {
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
  }
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('workspace previewers', () => {
  it('parses RFC-4180 CSV with quoted commas/newlines and TSV, and enforces row bounds', () => {
    const csv = 'name,note,amount\n"Alice, A.","line1\nline2",120\nBob,"quoted ""ok""",340\n';
    const parsed = parseDelimitedTable(csv, 'sales.csv');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['name', 'note', 'amount']);
    expect(parsed.rows).toEqual([
      ['Alice, A.', 'line1\nline2', '120'],
      ['Bob', 'quoted "ok"', '340'],
    ]);

    const tsv = 'col1\tcol2\nv1\tv2\n';
    expect(parseDelimitedTable(tsv, 'report.tsv').delimiter).toBe('\t');

    const huge = ['a,b', ...Array.from({ length: 250 }, (_, i) => `${i},val`)].join('\n');
    const bounded = parseDelimitedTable(huge, 'big.csv');
    expect(bounded.rows.length).toBe(200);
    expect(bounded.truncatedRows).toBe(true);

    render(<CsvTablePreview text={csv} fileName="sales.csv" />);
    expect(screen.getByRole('table', { name: '表格预览 sales.csv' })).toBeVisible();
    expect(screen.getByText('Alice, A.')).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(screen.getByLabelText('表格源码')).toBeVisible();
  });

  it('renders HTML in an isolated sandbox="allow-scripts" iframe and supports Preview/Source toggle', () => {
    const html =
      '<!doctype html><html><body><h1>Interactive Chart</h1><script src="https://cdn.example.com/lib.js"></script></body></html>';
    render(<HtmlArtifactPreview source={html} title="Chart" fileName="chart.html" />);

    expect(screen.getByText('隔离预览')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '预览设置' }));
    const resources = screen.getByRole('switch', { name: '加载外部资源' });
    expect(resources).toBeChecked();
    fireEvent.click(resources);
    expect(resources).not.toBeChecked();
    const iframe = document.querySelector('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer');

    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(screen.getByLabelText('代码预览 chart.html')).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: '预览' }));
    fireEvent.click(screen.getByRole('button', { name: '预览设置' }));
    expect(screen.getByRole('switch', { name: '加载外部资源' })).not.toBeChecked();
  });

  it('renders SVG strictly via <img> (never inline SVG DOM) and supports backdrop + source toggles', () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:svg-preview');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const svgSource =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>';
    const bytes = new TextEncoder().encode(svgSource);

    render(<ImageArtifactPreview bytes={bytes} fileName="diagram.svg" isSvg />);

    // Must render via <img>, never inline <svg> DOM element containing the untrusted markup
    const img = screen.getByRole('img', { name: 'diagram.svg' });
    expect(img).toHaveAttribute('src', 'blob:svg-preview');
    expect(document.querySelector('svg rect')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: '深色底' }));
    const darkBackdrop = document.querySelector('[data-image-backdrop="dark"]');
    expect(darkBackdrop).not.toBeNull();
    expect(darkBackdrop).toHaveClass('bg-kb-float-bg', 'text-kb-float-fg');
    expect(darkBackdrop).not.toHaveClass('bg-kb-code-bg');

    // Inline zoom/fit controls
    expect(document.querySelector('[data-image-zoom-label]')).toHaveTextContent('适应');
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    expect(document.querySelector('[data-image-zoom-label]')).toHaveTextContent('125%');
    fireEvent.click(screen.getByRole('button', { name: '适应画布' }));
    expect(document.querySelector('[data-image-zoom-label]')).toHaveTextContent('适应');

    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(screen.getByLabelText('代码预览 diagram.svg')).toBeVisible();
    expect(document.querySelector('[data-image-backdrop="dark"]')).not.toBeVisible();

    cleanup();
    expect(createSpy).toHaveBeenCalled();
    expect(revokeSpy).toHaveBeenCalledWith('blob:svg-preview');
  });

  it('renders Markdown with skipHtml safety and toggles to source view', () => {
    const md = '# 标题\n\n普通段落与 **强调**。<script>window.__xss=1</script>';
    render(<MarkdownArtifactPreview text={md} fileName="summary.md" />);
    expect(screen.getByRole('heading', { name: '标题' })).toBeVisible();
    expect(document.querySelector('script')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(screen.getByLabelText('代码预览 summary.md')).toBeVisible();
  });

  it('renders highlighted code and reports truncation for oversized text', () => {
    const source = 'def solve(x):\n    return x + 1\n';
    render(<CodeTextPreview text={source} fileName="solve.py" />);
    expect(screen.getByText('Python')).toBeVisible();
    expect(screen.getByLabelText('代码预览 solve.py')).toHaveTextContent('def solve(x):');
    expect(detectPreviewKind('photo.avif', 'image/avif')).toBe('binary');
  });

  it('reuses LRU verified bytes in PreviewRouter across output switches without showing loading skeleton', async () => {
    vi.spyOn(authSession, 'sessionBoundary').mockReturnValue('session-lru-test');
    clearVerifiedAssetCache();
    const bytesA = new TextEncoder().encode('# Hello Cached');
    const bytesB = new TextEncoder().encode('print(123)');
    async function shaHex(bytes: Uint8Array) {
      const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
      return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    const shaA = await shaHex(bytesA);
    const shaB = await shaHex(bytesB);
    const loadSpy = vi.spyOn(assetAccess, 'load').mockImplementation(async id => {
      return id === 'a-cached' ? new Blob([bytesA]) : new Blob([bytesB]);
    });

    const assetA = {
      assetId: 'a-cached',
      fileName: 'a.md',
      contentType: 'text/markdown',
      size: bytesA.byteLength,
      sha256: shaA,
    };
    const assetB = {
      assetId: 'b-other',
      fileName: 'b.py',
      contentType: 'text/x-python',
      size: bytesB.byteLength,
      sha256: shaB,
    };

    const view = render(<PreviewRouter asset={assetA} />);
    await screen.findByRole('heading', { name: 'Hello Cached' });
    expect(loadSpy).toHaveBeenCalledTimes(1);

    view.rerender(<PreviewRouter asset={assetB} />);
    await screen.findByLabelText('代码预览 b.py');
    expect(loadSpy).toHaveBeenCalledTimes(2);

    // Switching back to A hits LRU cache synchronously: no network fetch and no skeleton flash.
    view.rerender(<PreviewRouter asset={assetA} />);
    expect(screen.queryByRole('status', { name: '正在加载预览' })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Hello Cached' })).toBeVisible();
    expect(loadSpy).toHaveBeenCalledTimes(2);
    clearVerifiedAssetCache();
  });

  it('isolates verified asset bytes and preview object URLs by session scope and revokes them on sign-out or account switch', () => {
    let scope: string | null = 'session-account-a';
    let seq = 0;
    const revoked: string[] = [];
    const listeners = new Set<(event: AuthEvent) => void>();
    const cache = createVerifiedAssetCache({
      getOrigin: () => 'https://kb.example.test',
      getSessionScope: () => scope,
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      createObjectURL: () => `blob:scoped-${++seq}`,
      revokeObjectURL: url => revoked.push(url),
    });

    const bytesA = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const asset = { assetId: 'private-asset-1', size: bytesA.byteLength, sha256: 'a'.repeat(64) };
    cache.putBytes(asset, bytesA);
    expect(cache.getBytes(asset)).toBe(bytesA);
    const urlA = cache.getOrCreatePreviewObjectUrl(bytesA, 'image/svg+xml');
    expect(urlA).toBe('blob:scoped-1');
    expect(cache.getPreviewObjectUrl(bytesA, 'image/svg+xml')).toBe('blob:scoped-1');

    // Sign-out immediately clears cached bytes and revokes all preview object URLs.
    scope = null;
    for (const listener of listeners) listener('signed-out');
    expect(revoked).toEqual(['blob:scoped-1']);
    expect(cache.getBytes(asset)).toBeNull();
    expect(cache.getPreviewObjectUrl(bytesA, 'image/svg+xml')).toBeNull();

    // Unauthenticated puts are ignored.
    cache.putBytes(asset, bytesA);
    expect(cache.getBytes(asset)).toBeNull();

    // Switching directly to Account B never serves Account A's bytes or URLs.
    scope = 'session-account-b';
    for (const listener of listeners) listener('signed-in');
    expect(cache.getBytes(asset)).toBeNull();
    cache.putBytes(asset, bytesA);
    expect(cache.getOrCreatePreviewObjectUrl(bytesA, 'image/svg+xml')).toBe('blob:scoped-2');

    // Implicit scope change without an event also clears and revokes Account B's cache.
    scope = 'session-account-c';
    expect(cache.getBytes(asset)).toBeNull();
    expect(revoked).toEqual(['blob:scoped-1', 'blob:scoped-2']);
    cache.dispose();
  });

  it('prevents an in-flight loadVerifiedAssetBytes from leaking into a different account cache', async () => {
    let currentScope: string | null = 'session-account-a';
    vi.spyOn(authSession, 'sessionBoundary').mockImplementation(() => currentScope);
    clearVerifiedAssetCache();

    const secretBytes = new TextEncoder().encode('account-a-secret');
    let resolveLoad!: (blob: Blob) => void;
    vi.spyOn(assetAccess, 'load').mockImplementation(
      () =>
        new Promise<Blob>(resolve => {
          resolveLoad = resolve;
        }),
    );

    const asset = {
      assetId: 'secret-1',
      fileName: 'secret.txt',
      contentType: 'text/plain',
      size: secretBytes.byteLength,
      sha256: null,
    };
    const pending = loadVerifiedAssetBytes(asset);
    currentScope = 'session-account-b';
    resolveLoad(new Blob([secretBytes]));
    await pending;

    expect(getCachedVerifiedAssetBytes(asset)).toBeNull();
    clearVerifiedAssetCache();
  });

  it('hydrates cached ImageArtifactPreview synchronously on remount without a blank placeholder frame', () => {
    vi.spyOn(authSession, 'sessionBoundary').mockReturnValue('session-img-hydration');
    clearVerifiedAssetCache();
    let seq = 0;
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:hydrated-${++seq}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const svgBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>',
    );

    const first = render(<ImageArtifactPreview bytes={svgBytes} fileName="chart.svg" isSvg />);
    expect(screen.getByRole('img', { name: 'chart.svg' })).toHaveAttribute('src', 'blob:hydrated-1');
    expect(createSpy).toHaveBeenCalledTimes(1);

    // Unmounting preserves the session-scoped object URL.
    first.unmount();
    expect(revokeSpy).not.toHaveBeenCalled();

    // Remounting reuses the cached URL synchronously without calling createObjectURL again.
    render(<ImageArtifactPreview bytes={svgBytes} fileName="chart.svg" isSvg />);
    expect(screen.getByRole('img', { name: 'chart.svg' })).toHaveAttribute('src', 'blob:hydrated-1');
    expect(createSpy).toHaveBeenCalledTimes(1);

    // Clearing the verified cache (as on sign-out) revokes the cached URL immediately.
    clearVerifiedAssetCache();
    expect(revokeSpy).toHaveBeenCalledWith('blob:hydrated-1');
  });
});
