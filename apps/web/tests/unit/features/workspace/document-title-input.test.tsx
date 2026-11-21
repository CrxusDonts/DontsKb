import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentTitleInput } from '../../../../src/features/workspace/document-title-input';

afterEach(cleanup);

describe('DocumentTitleInput', () => {
  it('标题末尾按 ArrowDown 可无缝跳入正文，但在标题中间保留默认光标移动', () => {
    const onEnter = vi.fn();
    render(
      <DocumentTitleInput
        title="产品设计笔记"
        documentId="doc-1"
        disabled={false}
        onChange={vi.fn()}
        onCompositionChange={vi.fn()}
        onEnter={onEnter}
      />,
    );
    const textbox = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '页面标题' });
    textbox.focus();

    textbox.setSelectionRange(2, 2);
    expect(fireEvent.keyDown(textbox, { key: 'ArrowDown' })).toBe(true);
    expect(onEnter).not.toHaveBeenCalled();

    textbox.setSelectionRange(textbox.value.length, textbox.value.length);
    expect(fireEvent.keyDown(textbox, { key: 'ArrowDown' })).toBe(false);
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it('中文输入法组合态中按 ArrowDown 或 Enter 不误触发跳转', () => {
    const onEnter = vi.fn();
    render(
      <DocumentTitleInput
        title=""
        documentId="doc-2"
        disabled={false}
        onChange={vi.fn()}
        onCompositionChange={vi.fn()}
        onEnter={onEnter}
      />,
    );
    const textbox = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '页面标题' });
    fireEvent.compositionStart(textbox);
    fireEvent.keyDown(textbox, { key: 'ArrowDown' });
    fireEvent.keyDown(textbox, { key: 'Enter' });
    expect(onEnter).not.toHaveBeenCalled();
  });
});
