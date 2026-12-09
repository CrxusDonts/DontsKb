import { HTML_FIT_MESSAGE_TYPE } from '@dontskb/editor/browser/html-embed-fit';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildThemedWidgetHtml,
  InlineWidgetBlock,
  isLikelyTruncatedWidgetHtml,
} from '../../../../../src/features/personal-agent/messages/inline-widget-block';
import {
  MarkdownCodeBlock,
  MarkdownStreamingContext,
} from '../../../../../src/features/personal-agent/messages/markdown-code-block';
import { matchMediaStub } from '../../../../support/match-media';

beforeEach(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('buildThemedWidgetHtml', () => {
  it('wraps HTML fragments with viewport meta and light/dark DontsKb theme variables', () => {
    const light = buildThemedWidgetHtml('<button id="run">演示</button>', false);
    expect(light).toContain('<!doctype html>');
    expect(light).toContain('<html data-theme="light">');
    expect(light).toContain('<meta charset="utf-8">');
    expect(light).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
    expect(light).toContain('<style data-dontskb-theme>');
    expect(light).toContain('--kb-bg:#f6f6f4;');
    expect(light).toContain('--kb-surface:#fbfbfa;');
    expect(light).toContain('--kb-border:#dcdcd8;');
    expect(light).toContain('--kb-fg:#111113;');
    expect(light).toContain('--kb-muted:#6e6e73;');
    expect(light).toContain('--kb-accent:#b4791f;');
    expect(light).toContain('--kb-accent-fg:#ffffff;');
    expect(light).toContain('--kb-success:#3f7d58;');
    expect(light).toContain('--kb-warning:#b4791f;');
    expect(light).toContain('--kb-danger:#c2452d;');
    expect(light).toContain('--kb-font-sans:');
    expect(light).toContain('--kb-font-mono:');
    expect(light).toContain('<button id="run">演示</button>');

    const dark = buildThemedWidgetHtml('<div>dark</div>', true);
    expect(dark).toContain('<html data-theme="dark">');
    expect(dark).toContain('color-scheme:dark;');
    expect(dark).toContain('--kb-bg:#0b0b0d;');
    expect(dark).toContain('--kb-surface:#1e1e22;');
    expect(dark).toContain('--kb-fg:#f5f5f7;');
    expect(dark).toContain('--kb-accent:#e9b45c;');
  });

  it('injects theme style into full HTML documents without double wrapping', () => {
    const raw = '<!DOCTYPE html><html lang="zh-CN"><head><title>Calc</title></head><body><p>$100</p></body></html>';
    const themed = buildThemedWidgetHtml(raw, true);
    expect(themed.match(/<html\b/gi)).toHaveLength(1);
    expect(themed).toContain('<html lang="zh-CN" data-theme="dark">');
    expect(themed).toContain('<head>\n<style data-dontskb-theme>');
    expect(themed).toContain('<title>Calc</title>');
    expect(themed).toContain('<p>$100</p>');
  });
});

describe('InlineWidgetBlock', () => {
  it('shows quiet placeholder while streaming and never mounts HtmlPreview iframe', () => {
    const { container } = render(
      <InlineWidgetBlock code="<div>partial <script>alert(1)" isStreaming />,
    );

    expect(screen.getByText('正在生成交互微件…')).toBeVisible();
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByRole('button', { name: '全屏查看交互微件' })).toBeDisabled();

    // User can still switch to source tab while streaming
    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(container.querySelector('pre')).toHaveTextContent('<div>partial <script>alert(1)');
  });

  it('mounts sandboxed HtmlPreview when settled, toggles preview/source, and expands in fullscreen dialog', async () => {
    const snippet = '<div><input type="range" min="1" max="10" value="5" /></div>';
    const { container } = render(<InlineWidgetBlock code={snippet} isStreaming={false} />);

    const iframe = screen.getByTitle('交互微件') as HTMLIFrameElement;
    expect(iframe.tagName).toBe('IFRAME');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');

    // Toggle to source and back to preview
    fireEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(container.querySelector('pre')).toHaveTextContent(snippet);
    expect(container.querySelector('pre')).not.toHaveAttribute('hidden');
    fireEvent.click(screen.getByRole('radio', { name: '预览' }));
    expect(container.querySelector('pre')).toHaveAttribute('hidden');

    // Open fullscreen dialog
    const expandButton = screen.getByRole('button', { name: '全屏查看交互微件' });
    expect(expandButton).toBeEnabled();
    fireEvent.click(expandButton);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeVisible();
    const fullscreenIframe = screen.getByTitle('交互微件（全屏）');
    expect(fullscreenIframe).toBeVisible();
    expect((fullscreenIframe.closest('.html-preview') as HTMLElement).style.height).toBe('72vh');
  });

  it('reacts live when document theme changes between light and dark', async () => {
    render(<InlineWidgetBlock code="<p>Theme test</p>" isStreaming={false} />);

    const getInitPayload = (iframe: HTMLIFrameElement) => {
      const instanceId = (iframe.getAttribute('src') ?? '').split('#')[1]!;
      const postMessage = vi.fn();
      Object.defineProperty(iframe, 'contentWindow', {
        configurable: true,
        value: { postMessage },
      });
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            source: iframe.contentWindow,
            data: { type: 'dontskb-html-host-ready', instanceId },
          }),
        );
      });
      return postMessage.mock.calls[0]?.[0] as { srcdoc?: string } | undefined;
    };

    const lightFrame = screen.getByTitle('交互微件') as HTMLIFrameElement;
    const lightPayload = getInitPayload(lightFrame);
    expect(lightPayload?.srcdoc).toContain('--kb-bg:#f6f6f4;');

    act(() => {
      document.documentElement.dataset.theme = 'dark';
    });

    await waitFor(() => {
      const nextFrame = screen.getByTitle('交互微件') as HTMLIFrameElement;
      expect(nextFrame).not.toBe(lightFrame);
    });

    const darkFrame = screen.getByTitle('交互微件') as HTMLIFrameElement;
    const darkPayload = getInitPayload(darkFrame);
    expect(darkPayload?.srcdoc).toContain('--kb-bg:#0b0b0d;');
  });

  it('routes dontskb-widget fenced blocks in MarkdownCodeBlock and respects MarkdownStreamingContext', () => {
    const view = render(
      <MarkdownStreamingContext.Provider value={true}>
        <MarkdownCodeBlock>
          <code className="language-dontskb-widget">{'<button>Click</button>\n'}</code>
        </MarkdownCodeBlock>
      </MarkdownStreamingContext.Provider>,
    );

    expect(view.container.querySelector('[data-block-variant="dontskb-widget"]')).toBeInTheDocument();
    expect(screen.getByText('正在生成交互微件…')).toBeVisible();
    expect(view.container.querySelector('iframe')).toBeNull();

    view.rerender(
      <MarkdownStreamingContext.Provider value={false}>
        <MarkdownCodeBlock>
          <code className="language-dontskb-widget">{'<button>Click</button>\n'}</code>
        </MarkdownCodeBlock>
      </MarkdownStreamingContext.Provider>,
    );

    expect(screen.getByTitle('交互微件')).toBeVisible();
  });

  it('renders frameless flush preview with responsive 450px/760px height ceiling aligned to HtmlPreview', async () => {
    const originalMatchMedia = window.matchMedia;
    try {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: matchMediaStub(query => query === '(min-width: 640px)'),
      });

      const { container } = render(<InlineWidgetBlock code="<div>Interactive chart</div>" isStreaming={false} />);
      const viewport = container.querySelector('[data-widget-viewport]') as HTMLElement;
      expect(viewport).toHaveClass('max-h-[450px]', 'sm:max-h-[760px]', 'overflow-auto');
      expect(viewport.parentElement).not.toHaveClass('p-2.5');

      const iframe = screen.getByTitle('交互微件') as HTMLIFrameElement;
      const preview = iframe.closest('.html-preview') as HTMLElement;
      expect(preview).toHaveClass('border-0', 'rounded-none');
      expect(preview).not.toHaveClass('border-kb-hairline');

      const instanceId = (iframe.getAttribute('src') ?? '').split('#')[1]!;
      Object.defineProperty(iframe, 'contentWindow', {
        configurable: true,
        value: { postMessage: vi.fn() },
      });

      // Desktop viewport allows autoHeight up to 760px and caps taller content at 760px
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            source: iframe.contentWindow,
            data: { type: HTML_FIT_MESSAGE_TYPE, instanceId, width: 640, height: 680, scaledHeight: 680 },
          }),
        );
      });
      await waitFor(() => expect(preview.style.height).toBe('680px'));

      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            source: iframe.contentWindow,
            data: { type: HTML_FIT_MESSAGE_TYPE, instanceId, width: 640, height: 980, scaledHeight: 980 },
          }),
        );
      });
      await waitFor(() => expect(preview.style.height).toBe('760px'));
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
    }
  });

  it('caps inline preview autoHeight at 450px on narrow mobile viewports', async () => {
    const originalMatchMedia = window.matchMedia;
    try {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: matchMediaStub(() => false),
      });

      render(<InlineWidgetBlock code="<div>Mobile widget</div>" isStreaming={false} />);
      const iframe = screen.getByTitle('交互微件') as HTMLIFrameElement;
      const preview = iframe.closest('.html-preview') as HTMLElement;
      const instanceId = (iframe.getAttribute('src') ?? '').split('#')[1]!;
      Object.defineProperty(iframe, 'contentWindow', {
        configurable: true,
        value: { postMessage: vi.fn() },
      });

      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            source: iframe.contentWindow,
            data: { type: HTML_FIT_MESSAGE_TYPE, instanceId, width: 340, height: 620, scaledHeight: 620 },
          }),
        );
      });
      await waitFor(() => expect(preview.style.height).toBe('450px'));
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
    }
  });

  it('shows a calm truncated fallback when settled widget HTML has an unclosed script or style tag', () => {
    expect(isLikelyTruncatedWidgetHtml('<div>ok</div><script>const s = "<style>";</script>')).toBe(false);
    expect(isLikelyTruncatedWidgetHtml('<div>ok</div><script>const x = 1')).toBe(true);
    expect(isLikelyTruncatedWidgetHtml('<style>.card { padding:')).toBe(true);

    const { container } = render(
      <InlineWidgetBlock code={'<div>partial</div><script>const x = 1'} isStreaming={false} />,
    );
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('[data-widget-status="truncated"]')).toBeInTheDocument();
    expect(screen.getByText('交互微件内容未完整输出（可能被截断）')).toBeVisible();
    expect(screen.getByRole('button', { name: '全屏查看交互微件' })).toBeDisabled();
  });
});
