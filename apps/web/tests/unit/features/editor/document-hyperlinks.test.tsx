import type { EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';
import { configurePlatform, getPlatform } from '../../../../src/platform/runtime';

const browserPlatform = getPlatform();
const documentId = '11111111-1111-4111-8111-111111111111';

afterEach(() => configurePlatform(browserPlatform));

function renderLink(href: string, editable = false, onOpenInternalLink = vi.fn()) {
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'source' },
        content: [{ type: 'text', text: '查看文章', marks: [{ type: 'link', attrs: { href } }] }],
      },
    ],
  };
  render(
    <DocumentEditor content={content} editable={editable} onChange={vi.fn()} onOpenInternalLink={onOpenInternalLink} />,
  );
  return { link: screen.getByRole('link', { name: '查看文章' }), onOpenInternalLink };
}

it('opens a normal same-origin hyperlink through the document navigation callback', () => {
  const { link, onOpenInternalLink } = renderLink(`${location.origin}/documents/${documentId}?block=target-block`);
  expect(fireEvent.click(link)).toBe(false);
  expect(onOpenInternalLink).toHaveBeenCalledWith(documentId, 'target-block');
});

it('recognizes the connected server URL when the desktop webview uses a different origin', () => {
  configurePlatform({ ...browserPlatform, kind: 'desktop', apiOrigin: 'https://kb.test' });
  const { link, onOpenInternalLink } = renderLink(`https://kb.test/documents/${documentId}#block-target-block`);
  expect(fireEvent.click(link)).toBe(false);
  expect(onOpenInternalLink).toHaveBeenCalledWith(documentId, 'target-block');
});

it('keeps plain clicks available for editing hyperlink text', () => {
  const { link, onOpenInternalLink } = renderLink(`${location.origin}/documents/${documentId}`, true);
  fireEvent.click(link);
  expect(onOpenInternalLink).not.toHaveBeenCalled();
});

it.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])(
  'preserves browser link gestures (%j)',
  modifiers => {
    const { link, onOpenInternalLink } = renderLink(`${location.origin}/documents/${documentId}`);
    expect(fireEvent.click(link, modifiers)).toBe(true);
    expect(onOpenInternalLink).not.toHaveBeenCalled();
  },
);

it('leaves external hyperlink navigation to the browser', () => {
  const { link, onOpenInternalLink } = renderLink(`https://other.test/documents/${documentId}`);
  expect(fireEvent.click(link)).toBe(true);
  expect(link).toHaveAttribute('target', '_blank');
  expect(onOpenInternalLink).not.toHaveBeenCalled();
});
