import type { EditorDocument } from '@dontskb/editor';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadOnlyDocumentContent } from '../../../../src/features/documents/read-only-document-content';

const renderDiagram = vi.hoisted(() => vi.fn());
vi.mock('@dontskb/editor/browser/mermaid-renderer', () => ({ renderMermaid: renderDiagram }));

beforeEach(() => {
  renderDiagram
    .mockReset()
    .mockResolvedValue('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>diagram</text></svg>');
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:readonly'), revokeObjectURL: vi.fn() }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

describe('ReadOnlyDocumentContent rich code blocks', () => {
  it('renders mermaid, rich blocks with presentation frame, and ordinary code blocks', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    const doc: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: {
            blockId: 'mermaid-1',
            language: 'mermaid',
            widthPercent: 80,
            alignment: 'center',
            blockHeight: 280,
          },
          content: [{ type: 'text', text: 'flowchart LR\n  A --> B' }],
        },
        {
          type: 'codeBlock',
          attrs: {
            blockId: 'metrics-1',
            language: 'dontskb-metrics',
            widthPercent: 60,
            alignment: 'right',
          },
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                title: '延迟指标',
                items: [{ label: 'P95', value: '120ms', delta: '-10%', trend: 'down' }],
              }),
            },
          ],
        },
        {
          type: 'codeBlock',
          attrs: { blockId: 'code-1', language: 'typescript' },
          content: [{ type: 'text', text: 'const x = 1;' }],
        },
      ],
    };

    const { container } = render(<ReadOnlyDocumentContent content={doc} onNavigateInternal={vi.fn()} />);

    expect(await screen.findByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
    const mermaidEl = container.querySelector<HTMLElement>('[data-blockid="mermaid-1"]')!;
    expect(mermaidEl.style.width).toBe('80%');
    expect(mermaidEl.style.height).toBe('280px');
    expect(mermaidEl).toHaveAttribute('data-alignment', 'center');

    const metricsEl = container.querySelector<HTMLElement>('[data-blockid="metrics-1"]')!;
    expect(metricsEl.style.width).toBe('60%');
    expect(metricsEl).toHaveAttribute('data-alignment', 'right');
    expect(screen.getByText('延迟指标')).toBeVisible();
    expect(screen.getByText('120ms')).toBeVisible();

    await userEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(metricsEl.querySelector('pre')).toHaveTextContent('延迟指标');
    await userEvent.click(screen.getByRole('radio', { name: '视图' }));
    expect(screen.getByText('延迟指标')).toBeVisible();

    const copyButtons = screen.getAllByRole('button', { name: '复制源码' });
    await userEvent.click(copyButtons[1]!);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('延迟指标'));

    const normalPre = container.querySelector<HTMLElement>('[data-blockid="code-1"]')!;
    expect(normalPre.tagName).toBe('PRE');
    expect(normalPre).toHaveTextContent('const x = 1;');
  });
});

it('follows relative and same-origin block links in the current preview', async () => {
  const documentId = '4f9bdb07-007b-4986-b6bb-04f3c5f7e98c';
  const path = '/documents/' + documentId;
  const links = [
    { text: '相对链接', href: path + '?block=one' },
    { text: '绝对链接', href: location.origin + path + '#block-two' },
    { text: '外部链接', href: 'https://other.example.test' + path },
  ];
  const content: EditorDocument = {
    type: 'doc',
    content: links.map(({ text, href }, index) => ({
      type: 'paragraph',
      attrs: { blockId: 'page-link-' + index },
      content: [{ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }],
    })),
  };
  const navigate = vi.fn();
  render(<ReadOnlyDocumentContent content={content} onNavigateInternal={navigate} />);
  await userEvent.click(screen.getByRole('link', { name: '相对链接' }));
  await userEvent.click(screen.getByRole('link', { name: '绝对链接' }));
  expect(navigate.mock.calls).toEqual([
    [documentId, 'one'],
    [documentId, 'two'],
  ]);
  expect(screen.getByRole('link', { name: '外部链接' })).toHaveAttribute('target', '_blank');
});

it('renders canonical assetImage, attachment, diagram, and htmlEmbed blocks in read-only view', () => {
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'assetImage',
        attrs: {
          blockId: 'img-1',
          assetId: '11111111-1111-4111-8111-111111111111',
          alt: '架构图',
          filename: 'arch.png',
          mimeType: 'image/png',
          size: 100,
        },
      },
      {
        type: 'attachment',
        attrs: {
          blockId: 'att-1',
          assetId: '22222222-2222-4222-8222-222222222222',
          filename: 'spec.pdf',
          mimeType: 'application/pdf',
          size: 200,
        },
      },
      {
        type: 'diagram',
        attrs: {
          blockId: 'dia-1',
          title: '系统流程图',
          sourceAssetId: null,
          previewAssetId: null,
        },
      },
      {
        type: 'htmlEmbed',
        attrs: {
          blockId: 'html-1',
          assetId: '33333333-3333-4333-8333-333333333333',
          filename: 'demo.html',
          mimeType: 'text/html',
          size: 300,
          title: '交互原型',
          caption: null,
          height: 420,
          externalResources: false,
        },
      },
    ],
  };

  const { container } = render(<ReadOnlyDocumentContent content={content} onNavigateInternal={vi.fn()} />);

  expect(container.querySelector('[data-blockid="img-1"]')).toHaveTextContent('架构图');
  expect(container.querySelector('[data-blockid="att-1"]')).toHaveTextContent('spec.pdf');
  expect(container.querySelector('[data-blockid="dia-1"]')).toHaveTextContent('系统流程图');
  expect(container.querySelector('[data-blockid="html-1"]')).toHaveTextContent('交互原型');
});
