import { createEditorExtensions, type EditorDocument } from '@dontskb/editor';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NodeSelection } from '@tiptap/pm/state';
import { Editor, EditorContent } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runSlashCommand } from '@dontskb/editor';
import { createCodeBlockNodeViewExtension } from '../../../../src/features/editor/node-views/code-block-node-view';

let editor: Editor | undefined;

const chartSource = JSON.stringify({
  type: 'bar',
  title: '季度营收',
  unit: '万元',
  data: [
    { label: 'Q1', value: 120 },
    { label: 'Q2', value: 185 },
  ],
});

function mountRichBlock(language: string, text: string, extraAttrs: Record<string, unknown> = {}, editable = true) {
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        attrs: { blockId: 'rich-stable', language, ...extraAttrs },
        ...(text ? { content: [{ type: 'text', text }] } : {}),
      },
      { type: 'paragraph', attrs: { blockId: 'after' } },
    ],
  };
  editor = new Editor({
    extensions: createEditorExtensions({ codeBlock: createCodeBlockNodeViewExtension() }),
    content,
    editable,
  });
  return render(<EditorContent editor={editor} />);
}

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

describe('Rich visual code blocks in editor', () => {
  it('renders rich block in visual mode by default, keeps presentation frame attrs, and toggles 视图 / 源码 safely', async () => {
    mountRichBlock('dontskb-chart', chartSource, { widthPercent: 75, alignment: 'center', blockHeight: 360 });
    const block = await screen.findByRole('group', { name: '代码块' });
    const before = editor!.getJSON();

    const frame = document.querySelector<HTMLElement>('.image-presentation-frame')!;
    expect(frame.style.width).toBe('75%');
    expect(frame.style.height).toBe('360px');
    expect(document.querySelector('[data-alignment="center"]')).not.toBeNull();
    expect(screen.getByText('季度营收')).toBeVisible();
    expect(screen.getByRole('radio', { name: '视图' })).toHaveAttribute('aria-checked', 'true');

    const pre = block.querySelector('pre.state-switch-panel')!;
    expect(pre).not.toBeVisible();

    await userEvent.click(screen.getByRole('radio', { name: '源码' }));
    expect(pre).toBeVisible();
    expect(screen.getByRole('combobox', { name: '代码语言' })).toHaveTextContent('图表');

    await userEvent.click(screen.getByRole('radio', { name: '视图' }));
    expect(pre).not.toBeVisible();
    expect(editor!.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor!.getJSON()).toEqual(before);
  });

  it('supports inline source drawer editing and clipboard copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    mountRichBlock(
      'dontskb-metrics',
      JSON.stringify({
        title: '核心指标',
        items: [{ label: '可用性', value: '99.95%', trend: 'up' }],
      }),
    );

    const block = await screen.findByRole('group', { name: '代码块' });
    expect(screen.getByText('核心指标')).toBeVisible();
    expect(screen.getByText('99.95%')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: '复制代码' }));
    expect(writeText).toHaveBeenCalledWith(editor!.state.doc.firstChild!.textContent);
    expect(screen.getByRole('status')).toHaveTextContent('已复制');

    await userEvent.click(screen.getByRole('button', { name: '编辑源码' }));
    expect(block.querySelector('pre.state-switch-panel')).toBeVisible();
    expect(screen.getByText('核心指标')).toBeVisible();
  });

  it('renders timeline and tabs blocks cleanly and starts empty rich blocks in source mode', async () => {
    mountRichBlock(
      'dontskb-tabs',
      JSON.stringify({
        title: '架构对照',
        tabs: [
          { label: '方案一', summary: '低风险' },
          { label: '方案二', summary: '高扩展' },
        ],
      }),
    );
    expect(await screen.findByRole('tab', { name: '方案一' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: '方案二' }));
    expect(screen.getByText('高扩展')).toBeVisible();

    editor?.destroy();
    cleanup();
    mountRichBlock('dontskb-timeline', '');
    expect(await screen.findByRole('radio', { name: '源码' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('group', { name: '代码块' }).querySelector('pre.state-switch-panel')).toBeVisible();
  });

  it('inserts valid rich block starter templates from slash commands', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'p-1' }, content: [{ type: 'text', text: '/' }] }],
    };
    editor = new Editor({
      extensions: createEditorExtensions({ codeBlock: createCodeBlockNodeViewExtension() }),
      content,
    });
    render(<EditorContent editor={editor} />);

    let inserted = false;
    act(() => {
      editor!.commands.setTextSelection(2);
      inserted = runSlashCommand(editor!, 'rich-timeline', { from: 1, to: 2 }, vi.fn());
    });
    expect(inserted).toBe(true);
    const firstNode = editor.getJSON().content?.[0];
    expect(firstNode?.type).toBe('codeBlock');
    expect(firstNode?.attrs?.language).toBe('dontskb-timeline');
    expect(await screen.findByText('阶段推进计划')).toBeVisible();
  });

  it('inserts mindmap template via slash command, switches layout, expands outline below, and undoes cleanly', async () => {
    const content: EditorDocument = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'p-mm' }, content: [{ type: 'text', text: '/' }] }],
    };
    editor = new Editor({
      extensions: createEditorExtensions({ codeBlock: createCodeBlockNodeViewExtension() }),
      content,
    });
    render(<EditorContent editor={editor} />);

    let inserted = false;
    act(() => {
      editor!.commands.setTextSelection(2);
      inserted = runSlashCommand(editor!, 'rich-mindmap', { from: 1, to: 2 }, vi.fn());
    });
    expect(inserted).toBe(true);
    const firstNode = editor.getJSON().content?.[0];
    expect(firstNode?.type).toBe('codeBlock');
    expect(firstNode?.attrs?.language).toBe('dontskb-mindmap');
    expect(firstNode?.attrs?.blockId).toBe('p-mm');

    const expandButton = await screen.findByRole('button', { name: '展开为正文大纲' });
    await userEvent.click(expandButton);

    const blocksAfterExpand = editor.getJSON().content ?? [];
    expect(blocksAfterExpand[0]?.type).toBe('codeBlock');
    expect(blocksAfterExpand[1]?.type).toBe('heading');
    expect(blocksAfterExpand[1]?.attrs?.level).toBe(2);
    expect(blocksAfterExpand.some(b => b.type === 'heading' && b.attrs?.level === 1)).toBe(false);

    act(() => {
      editor!.commands.undo();
    });
    const blocksAfterUndo = editor.getJSON().content ?? [];
    expect(blocksAfterUndo.some(b => b.type === 'heading')).toBe(false);
    expect(blocksAfterUndo[0]?.attrs?.blockId).toBe('p-mm');

    const layoutButton = screen.getByRole('button', { name: '切换思维导图布局' });
    await userEvent.click(layoutButton);
    expect(editor.state.doc.firstChild?.textContent).toContain('layout: both');
    expect(editor.state.doc.firstChild?.attrs.blockId).toBe('p-mm');
  });
});
