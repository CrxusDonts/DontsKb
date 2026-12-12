import { BackendApiError } from '@dontskb/api-client';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MemoryUpdatePill } from '../../../../../src/features/personal-agent/messages/memory-update-pill';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import type { MemoryUpdateEvent } from '../../../../../src/features/personal-agent/runtime/task-stream';

function makeEvent(
  source: MemoryUpdateEvent['source'],
  items: MemoryUpdateEvent['items'],
  taskId: string | null = 'task-1',
): MemoryUpdateEvent {
  return {
    taskId,
    source,
    items,
    occurredAt: '2026-12-07T12:00:00Z',
  };
}

describe('MemoryUpdatePill', () => {
  it('renders accurate single-item and multi-item pill labels for tool and background updates', () => {
    const cases: Array<{ events: MemoryUpdateEvent[]; expected: string }> = [
      {
        events: [
          makeEvent('tool', [{ id: 'm1', topic: '周报偏好', content: '先列风险', revision: 1, action: 'saved' }]),
        ],
        expected: '已记住 · 周报偏好',
      },
      {
        events: [
          makeEvent('tool', [{ id: 'm1', topic: '周报偏好', content: '先列风险', revision: 2, action: 'updated' }]),
        ],
        expected: '已更新记忆 · 周报偏好',
      },
      {
        events: [
          makeEvent('background', [
            { id: 'm2', topic: '技术栈', content: '偏好 Java 25', revision: 1, action: 'saved' },
          ]),
        ],
        expected: '已自动记住 · 技术栈',
      },
      {
        events: [
          makeEvent('background', [
            { id: 'm2', topic: '技术栈', content: '偏好 Java 25', revision: 3, action: 'updated' },
          ]),
        ],
        expected: '已自动更新 · 技术栈',
      },
      {
        events: [
          makeEvent('tool', [{ id: 'm3', topic: '旧习惯', content: '不再适用', revision: 2, action: 'forgotten' }]),
        ],
        expected: '已遗忘 · 旧习惯',
      },
      {
        events: [
          makeEvent('tool', [
            { id: 'm1', topic: '主题一', content: '内容一', revision: 1, action: 'saved' },
            { id: 'm2', topic: '主题二', content: '内容二', revision: 2, action: 'updated' },
          ]),
        ],
        expected: '已更新 2 条记忆',
      },
      {
        events: [
          makeEvent('tool', [{ id: 'm1', topic: '主题一', content: '内容一', revision: 1, action: 'saved' }]),
          makeEvent('background', [{ id: 'm2', topic: '主题二', content: '内容二', revision: 1, action: 'saved' }]),
        ],
        expected: '已自动更新 2 条记忆',
      },
      {
        events: [
          makeEvent('tool', [
            { id: 'm1', topic: '主题一', content: '内容一', revision: 1, action: 'saved', revoked: true },
          ]),
        ],
        expected: '已撤销记忆变更',
      },
    ];

    for (const testCase of cases) {
      const { unmount } = render(<MemoryUpdatePill events={testCase.events} />);
      expect(screen.getByRole('button', { name: `长期记忆更新：${testCase.expected}` })).toHaveTextContent(
        testCase.expected,
      );
      unmount();
    }
  });

  it('opens popover with memory details, source badges, manage link, and revokes via DELETE API with baseRevision', async () => {
    const user = userEvent.setup();
    const revokeMemory = vi.fn<PersonalAgentApi['revokeMemory']>(async () => ({
      id: 'mem-1',
      content: '以后写总结时先给结论再展开细节',
      sourceConversationId: 'conv-1',
      sourceTaskId: 'task-1',
      scope: null,
      revision: 5,
      createdAt: '2026-12-07T12:00:00Z',
      updatedAt: '2026-12-07T12:01:00Z',
      revokedAt: '2026-12-07T12:01:00Z',
    }));
    const onRevoked = vi.fn();

    render(
      <MemoryUpdatePill
        events={[
          makeEvent('tool', [
            {
              id: 'mem-1',
              topic: '写作习惯',
              content: '以后写总结时先给结论再展开细节',
              revision: 4,
              action: 'saved',
              revoked: false,
            },
          ]),
          makeEvent('background', [
            {
              id: 'mem-2',
              topic: '旧配置',
              content: '已废弃的旧部署地址',
              revision: 2,
              action: 'forgotten',
              revoked: false,
            },
          ]),
        ]}
        revokeMemory={revokeMemory}
        onRevoked={onRevoked}
      />,
    );

    await user.click(screen.getByRole('button', { name: /长期记忆更新：已自动更新 2 条记忆/ }));

    expect(screen.getByText('长期记忆更新')).toBeVisible();
    const manageLink = screen.getByRole('link', { name: /管理记忆/ });
    expect(manageLink).toHaveAttribute('href', expect.stringContaining('/settings?section=agent&tab=memory'));
    expect(screen.getByText('以后写总结时先给结论再展开细节')).toBeVisible();
    expect(screen.getByText('对话保存')).toBeVisible();
    expect(screen.getByText('新增')).toBeVisible();
    expect(screen.getByText('自动提炼')).toBeVisible();
    expect(screen.getByText('遗忘')).toBeVisible();

    // Only non-forgotten item shows an undo button.
    const undoButtons = screen.getAllByRole('button', { name: /撤销记忆/ });
    expect(undoButtons).toHaveLength(1);

    await user.click(undoButtons[0]!);

    await waitFor(() => expect(revokeMemory).toHaveBeenCalledTimes(1));
    const [id, operationId, baseRevision] = revokeMemory.mock.calls[0]!;
    expect(id).toBe('mem-1');
    expect(typeof operationId).toBe('string');
    expect(operationId.length).toBeGreaterThan(0);
    expect(baseRevision).toBe(4);
    expect(onRevoked).toHaveBeenCalledWith('mem-1', 4);

    expect(await screen.findByText('已撤销')).toBeVisible();
    expect(screen.queryByRole('button', { name: /撤销记忆/ })).not.toBeInTheDocument();
  });

  it('transitions pill to 已撤销记忆变更 when the sole item is revoked and handles 404/409 gracefully', async () => {
    const user = userEvent.setup();
    const revoke404 = vi.fn<PersonalAgentApi['revokeMemory']>(async () => {
      throw new BackendApiError(404, 'not_found', 'Memory not found');
    });
    const onRevoked = vi.fn();

    const { unmount } = render(
      <MemoryUpdatePill
        events={[
          makeEvent('background', [
            { id: 'mem-404', topic: '时区', content: '使用北京时间', revision: 1, action: 'saved' },
          ]),
        ]}
        revokeMemory={revoke404}
        onRevoked={onRevoked}
      />,
    );

    await user.click(screen.getByRole('button', { name: /长期记忆更新：已自动记住 · 时区/ }));
    await user.click(screen.getByRole('button', { name: '撤销记忆：时区' }));

    await waitFor(() => expect(onRevoked).toHaveBeenCalledWith('mem-404', 1));
    expect(await screen.findByText('该记忆已不存在，已同步为已撤销。')).toBeVisible();
    expect(screen.getByRole('button', { name: '长期记忆更新：已撤销记忆变更' })).toBeInTheDocument();
    unmount();

    const revoke409 = vi.fn<PersonalAgentApi['revokeMemory']>(async () => {
      throw new BackendApiError(409, 'conflict', 'Revision conflict');
    });
    render(
      <MemoryUpdatePill
        events={[
          makeEvent('tool', [
            { id: 'mem-409', topic: '语言', content: '默认使用中文', revision: 2, action: 'updated' },
          ]),
        ]}
        revokeMemory={revoke409}
      />,
    );

    await user.click(screen.getByRole('button', { name: /长期记忆更新：已更新记忆 · 语言/ }));
    await user.click(screen.getByRole('button', { name: '撤销记忆：语言' }));

    expect(await screen.findByText('该记忆已有新版本，请前往「管理记忆」操作。')).toBeVisible();
    expect(screen.getByText('已变更')).toBeVisible();
    expect(screen.queryByRole('button', { name: '撤销记忆：语言' })).not.toBeInTheDocument();
  });
});
