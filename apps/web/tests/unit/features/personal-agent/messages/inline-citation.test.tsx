import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { InlineCitation } from '../../../../../src/features/personal-agent/cuelark/inline-citation';
import { prepareAgentCitations } from '../../../../../src/features/personal-agent/messages/citation-markdown';
import { TaskMessage } from '../../../../../src/features/personal-agent/messages/task-message';
import type { PersonalTask } from '../../../../../src/features/personal-agent/runtime/task-stream';

describe('InlineCitation', () => {
  it('opens a Cuelark HoverCard preview on hover/focus and triggers onSelect on click', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <p>
        结论参考
        <InlineCitation
          index={1}
          source={{
            title: '系统架构笔记',
            kind: 'document',
            detail: '修订 v4',
            excerpt: '统一外壳保持左侧栏不卸载，减少跨模块切换闪烁。',
          }}
          onSelect={onSelect}
        />
        。
      </p>,
    );

    const chip = screen.getByRole('button', { name: '引用 1：系统架构笔记' });
    expect(chip).toHaveAttribute('data-slot', 'inline-citation');
    expect(chip).toHaveTextContent('1');

    await user.hover(chip);
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-slot="hover-card-content"]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(card).toHaveClass('cuelark-agent');
    expect(within(card).getByText('修订 v4')).toBeVisible();
    expect(within(card).getByText('系统架构笔记')).toBeVisible();
    expect(within(card).getByText('统一外壳保持左侧栏不卸载，减少跨模块切换闪烁。')).toBeVisible();

    await user.click(chip);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('falls back to a safe external link when url is provided without onSelect and blocks unsafe schemes', () => {
    const { rerender } = render(
      <InlineCitation
        index={2}
        source={{
          title: 'Cloudflare Docs',
          kind: 'web_page',
          url: 'https://developers.cloudflare.com/workers/',
        }}
      />,
    );
    const link = screen.getByRole('link', { name: '引用 2：Cloudflare Docs' });
    expect(link).toHaveAttribute('href', 'https://developers.cloudflare.com/workers/');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    rerender(
      <InlineCitation
        index={3}
        source={{
          title: 'Unsafe Link',
          kind: 'web_page',
          url: 'javascript:alert(1)',
        }}
      />,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByLabelText('引用 3：Unsafe Link')).toHaveTextContent('3');
  });

  it('wires InlineCitation inside TaskMessage answers so hover previews the material and click opens MaterialViewer', async () => {
    const user = userEvent.setup();
    const material = {
      id: 'mat-arch',
      title: '前端架构共识',
      documentId: 'doc-arch',
      captureId: null,
      externalSource: null,
      revision: 3,
      sha256: 'abc123',
      characters: 320,
      readCharacters: 180,
      byteSize: 400,
      card: {
        kind: 'document' as const,
        subtitle: '修订 v3',
        summary: '正文权威数据为版本化 Tiptap JSON，Markdown 仅用于交换。',
        url: null,
        items: [],
      },
    };
    const task: PersonalTask = {
      id: 'task-cite',
      conversationId: 'conv-cite',
      goal: '说明存储格式',
      goalRevision: 1,
      status: 'completed',
      modelId: 'm-1',
      answer: '核心约束见[前端架构共识](dontskb-material:mat-arch)。',
      materials: [material],
      usedSources: [{ sourceTaskId: 'task-cite', material }],
      proposals: [],
      deliveries: [],
      modelRequests: 1,
      toolCalls: 1,
      activeMillis: 2000,
      historyTurns: 0,
      historyOmitted: 0,
      authorization: 1,
      plan: '',
      createdAt: '',
      updatedAt: '',
    };
    const read = vi.fn(async () => ({
      material,
      offset: 0,
      text: '完整摘录内容：版本化 Tiptap JSON 与块级 ID。',
      card: material.card,
    }));

    render(
      <TaskMessage
        task={task}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={read}
      />,
    );

    const chip = screen.getByRole('button', { name: '引用 1：前端架构共识' });
    expect(chip).toHaveAttribute('data-slot', 'inline-citation');
    expect(read).not.toHaveBeenCalled();

    // Hover opens preview card without N+1 material fetch
    await user.hover(chip);
    const preview = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-slot="hover-card-content"]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(within(preview).getByText('前端架构共识')).toBeVisible();
    expect(within(preview).getByText('正文权威数据为版本化 Tiptap JSON，Markdown 仅用于交换。')).toBeVisible();
    expect(read).not.toHaveBeenCalled();

    // Click opens MaterialViewer and fetches full material text
    fireEvent.click(chip);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('前端架构共识')).toBeVisible();
    fireEvent.click(within(dialog).getByText('查看冻结原文'));
    expect(within(dialog).getByText('完整摘录内容：版本化 Tiptap JSON 与块级 ID。')).toBeVisible();
  });

  it('strips redundant trailing pure-link reference lists while keeping commented and reading lists readable', () => {
    const verifiedTitles = new Map([
      ['mat-1', 'Google DeepMind Blog'],
      ['mat-2', 'Gemini API Docs'],
    ]);

    expect(
      prepareAgentCitations(
        '结论见正文[来源](dontskb-material:mat-1)。\n\n**参考依据:**\n\n- [Google DeepMind Blog](dontskb-material:mat-1)\n- [Gemini API Docs](dontskb-material:mat-2)',
        verifiedTitles,
      ).displayText,
    ).toBe('结论见正文[来源](dontskb-material:mat-1)。');

    expect(
      prepareAgentCitations(
        '结论见正文。\n\n**参考依据：**\n\n- [Google DeepMind 官方博客](dontskb-material:mat-1)：公布三档模型定位\n- [2](dontskb-material:mat-2)：说明 thinking_level',
        verifiedTitles,
      ).displayText,
    ).toBe(
      '结论见正文。\n\n**参考依据：**\n\n- [Google DeepMind 官方博客](dontskb-material:mat-1)：公布三档模型定位\n- Gemini API Docs[2](dontskb-material:mat-2)：说明 thinking_level',
    );

    expect(
      prepareAgentCitations(
        '推荐阅读：\n- [Google DeepMind Blog](dontskb-material:mat-1)\n- [2](dontskb-material:mat-2)',
        verifiedTitles,
      ).displayText,
    ).toBe(
      '推荐阅读：\n- [Google DeepMind Blog](dontskb-material:mat-1)\n- Gemini API Docs[2](dontskb-material:mat-2)',
    );
  });

  it('copies document and file names without exposing internal references or numbering them as sources', () => {
    const answer = '已保存[回调上线清单](dontskb-ref:doc:doc-1)，另附[报告](dontskb-ref:output:task/report)。';
    const { displayText, copyText, numbers } = prepareAgentCitations(answer, new Map());
    expect(displayText).toBe(answer);
    expect(copyText).toBe('已保存回调上线清单，另附报告。');
    expect(numbers.size).toBe(0);
  });

  it('keeps code, reference links and external URLs intact while removing private citations from copied prose', () => {
    const text = [
      '评审见[**商城**][m]和[外卖](dontskb-material:b)。[官网](https://example.org)',
      '',
      '`[示例](dontskb-material:x)`',
      '',
      '~~~md',
      '[代码](dontskb-material:b)',
      '~~~',
      '',
      '## 参考资料',
      '- [商城][m]',
      '',
      '[m]: dontskb-material:a',
    ].join('\n');
    const titles = new Map([
      ['a', '商城'],
      ['b', '外卖'],
    ]);
    const { displayText, copyText, numbers } = prepareAgentCitations(text, titles);
    expect([...numbers.keys()]).toEqual(['a', 'b']);
    expect(displayText).toContain('[m]: dontskb-material:a');
    expect(displayText).not.toContain('参考资料');
    expect(copyText).toBe(
      [
        '评审见**商城**和外卖。[官网](https://example.org)',
        '',
        '`[示例](dontskb-material:x)`',
        '',
        '~~~md',
        '[代码](dontskb-material:b)',
        '~~~',
        '',
        '## 参考资料',
        '- 商城',
      ].join('\n'),
    );
    expect(prepareAgentCitations(text, titles, true).displayText).toBe(text);
  });

  it('deduplicates trailing reference bullets in rendered TaskMessage while preserving Sources ordering', () => {
    const matA = {
      id: 'mat-a',
      title: 'Tavily 搜索 · Gemini 4 Pricing',
      documentId: null,
      captureId: null,
      externalSource: 'https://ai.google.dev/pricing',
      revision: 0,
      sha256: 'aaa',
      characters: 120,
      readCharacters: 120,
      byteSize: 120,
      card: {
        kind: 'web_page' as const,
        subtitle: 'ai.google.dev',
        summary: '定价说明',
        url: 'https://ai.google.dev/pricing',
        items: [],
      },
    };
    const matB = {
      id: 'mat-b',
      title: 'Tavily 网页 · Google DeepMind Blog',
      documentId: null,
      captureId: null,
      externalSource: 'https://deepmind.google/gemini',
      revision: 0,
      sha256: 'bbb',
      characters: 140,
      readCharacters: 140,
      byteSize: 140,
      card: {
        kind: 'web_page' as const,
        subtitle: 'deepmind.google',
        summary: '官方发布说明',
        url: 'https://deepmind.google/gemini',
        items: [],
      },
    };
    const task: PersonalTask = {
      id: 'task-refs',
      conversationId: 'conv-refs',
      goal: '对比模型',
      goalRevision: 1,
      status: 'completed',
      modelId: 'm-1',
      answer:
        '核心结论如下[来源](dontskb-material:mat-b)。\n\n**参考依据:**\n\n- [Google DeepMind Blog](dontskb-material:mat-b)\n- [Gemini 4 Pricing](dontskb-material:mat-a)',
      materials: [matA, matB],
      usedSources: [
        { sourceTaskId: 'task-refs', material: matA },
        { sourceTaskId: 'task-refs', material: matB },
      ],
      proposals: [],
      deliveries: [],
      modelRequests: 1,
      toolCalls: 2,
      activeMillis: 1500,
      historyTurns: 0,
      historyOmitted: 0,
      authorization: 1,
      plan: '',
      createdAt: '',
      updatedAt: '',
    };

    render(
      <TaskMessage
        task={task}
        busy={false}
        pending={null}
        save={vi.fn(async () => 'acknowledged' as const)}
        read={vi.fn(async () => ({ material: matB, offset: 0, text: '', card: matB.card }))}
      />,
    );

    const answer = screen.getByLabelText('Agent 回答');
    expect(within(answer).queryByText(/参考依据/)).not.toBeInTheDocument();
    expect(
      within(answer)
        .getAllByRole('button')
        .map(el => el.textContent),
    ).toEqual(['1']);
    expect(screen.getByRole('button', { name: /本回答引用了 2 份来源/ })).toBeVisible();
  });
});
