import { BackendApiError } from '@dontskb/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveModelSettingsHref } from '../../../../src/features/personal-agent/composer/agent-draft-storage';
import { AgentConversation } from '../../../../src/features/personal-agent/conversation/agent-conversation';
import {
  classifyMessageSendFailure,
  type MessageSendFailure,
  type SendMessageResult,
} from '../../../../src/features/personal-agent/runtime/operation-outcome';
import {
  readFrozenRequest,
  readPendingMessages,
  writeFrozenRequest,
} from '../../../../src/features/personal-agent/runtime/pending-messages';
import type { usePersonalAgent } from '../../../../src/features/personal-agent/runtime/use-personal-agent';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';

vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../src/features/assets/asset-api', () => ({ createAssetApi: () => ({}) }));
vi.mock('../../../../src/features/documents/use-document', () => ({
  createDocumentApi: () => ({ getDocument: vi.fn() }),
}));
vi.mock('../../../../src/features/captures/capture-api', () => ({
  createCaptureApi: () => ({ list: vi.fn().mockResolvedValue({ items: [] }) }),
}));
vi.mock('../../../../src/features/personal-agent/navigation', () => ({
  AgentInternalLink: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useAgentNavigate: () => vi.fn(),
}));

let prevShowModal: PropertyDescriptor | undefined;
let prevClose: PropertyDescriptor | undefined;

beforeAll(() => {
  prevShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  prevClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});

afterAll(() => {
  if (prevShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', prevShowModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (prevClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', prevClose);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

beforeEach(() => {
  localStorage.clear();
  clearNotifications();
});

afterEach(() => {
  cleanup();
});

function createAgentStub(overrides: Record<string, unknown> = {}) {
  return {
    owner: 'owner-1',
    origin: 'http://localhost:5174',
    selectionReady: true,
    conversationId: 'conv-1',
    snapshot: { conversation: { id: 'conv-1', title: '测试对话', sequence: 1, attention: [] }, tasks: [], messages: [] },
    connected: true,
    error: null,
    busy: false,
    retry: vi.fn(),
    catalog: {
      data: {
        revision: 1,
        defaultSource: 'personal',
        defaultProfileId: 'm1',
        items: [{ id: 'm1', name: '默认模型', enabled: true, archived: false }],
      },
      isPending: false,
      refetch: vi.fn(),
    },
    conversationModel: { data: null, refetch: vi.fn() },
    chooseModel: vi.fn(),
    pendingCreate: null,
    hasPendingCreate: () => false,
    create: vi.fn(),
    send: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof usePersonalAgent>;
}

describe('classifyMessageSendFailure', () => {
  it('classifies auth, permission, not-found, validation, and payload-too-large rejections', () => {
    expect(classifyMessageSendFailure(new BackendApiError(401, 'unauthenticated', 'token expired'))).toEqual({
      status: 'rejected',
      reason: '登录已过期，请重新登录后再试',
      code: 'unauthenticated',
      actionHint: 'relogin',
    });
    expect(classifyMessageSendFailure(new BackendApiError(401, 'invalid_credentials', 'bad token'))).toMatchObject({
      status: 'rejected',
      reason: '登录已过期，请重新登录后再试',
      actionHint: 'relogin',
    });
    expect(classifyMessageSendFailure(new BackendApiError(403, 'forbidden', 'no access'))).toEqual({
      status: 'rejected',
      reason: '没有权限执行此操作',
      code: 'forbidden',
    });
    expect(classifyMessageSendFailure(new BackendApiError(404, 'not_found', 'missing'))).toEqual({
      status: 'rejected',
      reason: '会话或引用对象不存在，请刷新后重试',
      code: 'not_found',
    });
    expect(classifyMessageSendFailure(new BackendApiError(400, 'invalid_request', '消息不能为空'))).toEqual({
      status: 'rejected',
      reason: '消息不能为空',
      code: 'invalid_request',
    });
    expect(classifyMessageSendFailure(new BackendApiError(400, 'invalid_request', 'x'.repeat(81)))).toEqual({
      status: 'rejected',
      reason: '请求内容不合法，请检查后重发',
      code: 'invalid_request',
    });
    expect(classifyMessageSendFailure(new BackendApiError(413, 'payload_too_large', 'too large'))).toEqual({
      status: 'rejected',
      reason: '内容或附件超出大小限制，请精简后再发',
      code: 'payload_too_large',
    });
  });

  it('classifies every 409 conflict variant accurately', () => {
    expect(
      classifyMessageSendFailure(new BackendApiError(409, 'operation_conflict', 'conflict'), { steer: true }),
    ).toEqual({
      status: 'rejected',
      reason: '当前任务已变化，请核对后再发',
      code: 'operation_conflict',
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'operation_conflict', 'conflict'))).toEqual({
      status: 'rejected',
      reason: '会话审批模式或状态已变化，请确认后再发',
      code: 'operation_conflict',
      invalidateConversations: true,
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'document_revision_conflict', 'stale'))).toEqual({
      status: 'rejected',
      reason: '目标文章已更新，请重新选择后再发',
      code: 'document_revision_conflict',
    });
    expect(
      classifyMessageSendFailure(new BackendApiError(409, 'revision_conflict', 'stale'), { hasWorkflow: true }),
    ).toEqual({
      status: 'rejected',
      reason: '来源材料已更新，请重新选择后再发',
      code: 'revision_conflict',
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'revision_conflict', 'stale'))).toEqual({
      status: 'rejected',
      reason: '模型或会话配置已变化，请确认后再发',
      code: 'revision_conflict',
      reloadModels: true,
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'agent_vision_required', 'vision'))).toEqual({
      status: 'rejected',
      reason: '当前消息包含图片，请切换到支持视觉的模型',
      code: 'agent_vision_required',
      actionHint: 'model_settings',
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'agent_document_draft_scope', 'scope'))).toEqual({
      status: 'rejected',
      reason: '请按选定的文章草稿范围重新发送',
      code: 'agent_document_draft_scope',
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'agent_budget_exhausted', 'budget'))).toEqual({
      status: 'rejected',
      reason: '本次执行预算已用尽',
      code: 'agent_budget_exhausted',
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'other_conflict', '状态冲突'))).toEqual({
      status: 'rejected',
      reason: '状态冲突',
      code: 'other_conflict',
    });
    expect(classifyMessageSendFailure(new BackendApiError(409, 'other_conflict', '   '))).toEqual({
      status: 'rejected',
      reason: '当前状态已变化，请核对后再发',
      code: 'other_conflict',
    });
  });

  it('distinguishes 503 model/sandbox rejections from dependency_unavailable and classifies unconfirmed errors', () => {
    expect(classifyMessageSendFailure(new BackendApiError(503, 'agent_model_unavailable', 'down'))).toEqual({
      status: 'rejected',
      reason: '模型服务暂不可用，请先检查模型配置',
      code: 'agent_model_unavailable',
      actionHint: 'model_settings',
      reloadModels: true,
    });
    expect(classifyMessageSendFailure(new BackendApiError(503, 'agent_sandbox_unavailable', 'down'))).toEqual({
      status: 'rejected',
      reason: '代码沙箱暂不可用，请检查 E2B 配置',
      code: 'agent_sandbox_unavailable',
    });
    expect(classifyMessageSendFailure(new BackendApiError(503, 'dependency_unavailable', 'down'))).toEqual({
      status: 'unconfirmed',
      reason: '服务暂时不可用，请稍后重试',
      code: 'dependency_unavailable',
    });
    expect(classifyMessageSendFailure(new BackendApiError(429, 'rate_limited', 'slow down'))).toEqual({
      status: 'unconfirmed',
      reason: '请求过于频繁，请稍后重试',
      code: 'rate_limited',
    });
    for (const status of [500, 502, 504, 524]) {
      expect(classifyMessageSendFailure(new BackendApiError(status, 'server_error', 'boom'))).toEqual({
        status: 'unconfirmed',
        reason: '服务暂时异常，未能确认是否送达',
        code: 'server_error',
      });
    }
    expect(classifyMessageSendFailure(new BackendApiError(408, 'request_timeout', 'timeout'))).toEqual({
      status: 'unconfirmed',
      reason: '请求超时，未能确认是否送达',
      code: 'request_timeout',
    });
    expect(classifyMessageSendFailure(new DOMException('aborted', 'AbortError'))).toEqual({
      status: 'unconfirmed',
      reason: '请求超时，未能确认是否送达',
    });
    expect(classifyMessageSendFailure(new TypeError('Failed to fetch'))).toEqual({
      status: 'unconfirmed',
      reason: '网络连接中断，未能确认是否送达',
    });
    expect(classifyMessageSendFailure(new BackendApiError(400, 'invalid_response', 'bad json'))).toEqual({
      status: 'unconfirmed',
      reason: '未能确认是否送达，可重试核实',
      code: 'invalid_response',
    });
    const unknown = classifyMessageSendFailure(new Error('TypeError: internal stack trace 0xdeadbeef'));
    expect(unknown).toEqual({
      status: 'unconfirmed',
      reason: '未能确认是否送达，可重试核实',
    });
    expect(unknown.reason).not.toContain('0xdeadbeef');
  });
});

describe('Inline bubble failure bar & recovery actions', () => {
  it('renders unconfirmed failure bar without spinner and supports retry, edit with draft confirm, and discard with info toast', async () => {
    const scope = JSON.stringify(['http://localhost:5174', 'owner-1', 'conv-1']);
    const send = vi
      .fn<(...args: unknown[]) => Promise<SendMessageResult>>()
      .mockResolvedValueOnce({
        ok: false,
        status: 'unconfirmed',
        reason: '网络连接中断，未能确认是否送达',
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 'unconfirmed',
        reason: '请求超时，未能确认是否送达',
      });

    render(
      <>
        <NotificationViewport />
        <AgentConversation agent={createAgentStub({ send })} />
      </>,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '弱网消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await screen.findByText('发送未确认 · 网络连接中断，未能确认是否送达');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Agent 正在响应' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeVisible();
    expect(screen.getByRole('button', { name: '编辑' })).toBeVisible();
    expect(screen.getByRole('button', { name: '删除' })).toBeVisible();

    const firstOperationId = String(send.mock.calls[0]?.[0]);
    writeFrozenRequest(scope, firstOperationId, { operationId: firstOperationId, content: '弱网消息' });

    // Retry reuses operationId and updates reason
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await screen.findByText('发送未确认 · 请求超时，未能确认是否送达');
    expect(send.mock.calls[1]?.[0]).toBe(firstOperationId);

    // Edit on unconfirmed protects existing draft via confirm dialog
    fireEvent.change(textbox, { target: { value: '已有草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    expect(await screen.findByText('当前输入框已有未发送草稿，是否用这条消息覆盖？')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '保留当前草稿' }));
    await waitFor(() => expect(screen.queryByText('恢复到输入框')).not.toBeInTheDocument());
    expect(textbox).toHaveValue('已有草稿');
    expect(screen.getByText('弱网消息')).toBeVisible();

    // Discard removes pending + frozen request and displays info toast
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    await waitFor(() => expect(screen.queryByText('弱网消息')).not.toBeInTheDocument());
    expect(readPendingMessages(scope)).toEqual([]);
    expect(readFrozenRequest(scope, firstOperationId)).toBeNull();
    expect(
      await screen.findByText('已移除本地未确认消息；若服务端已受理，刷新后会同步显示'),
    ).toBeVisible();
  });

  it('edits an unconfirmed message directly when composer is empty', async () => {
    const scope = JSON.stringify(['http://localhost:5174', 'owner-1', 'conv-1']);
    const send = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 'unconfirmed',
      reason: '服务暂时不可用，请稍后重试',
    });

    render(<AgentConversation agent={createAgentStub({ send })} />);
    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '需要修改的未确认消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await screen.findByText('发送未确认 · 服务暂时不可用，请稍后重试');
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    await waitFor(() => expect(textbox).toHaveValue('需要修改的未确认消息'));
    expect(readPendingMessages(scope)).toEqual([]);
  });

  it('renders rejected bar with 配置模型 link on agent_model_unavailable and discards cleanly without unconfirmed toast', async () => {
    const scope = JSON.stringify(['http://localhost:5174', 'owner-1', 'conv-1']);
    const send = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 'rejected',
      reason: '模型服务暂不可用，请先检查模型配置',
      code: 'agent_model_unavailable',
      actionHint: 'model_settings',
    } satisfies SendMessageResult);

    render(
      <>
        <NotificationViewport />
        <AgentConversation agent={createAgentStub({ send })} />
      </>,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '模型故障消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await screen.findByText('发送失败 · 模型服务暂不可用，请先检查模型配置');
    expect(screen.queryByRole('status', { name: 'Agent 正在响应' })).not.toBeInTheDocument();
    const settingsLink = screen.getByRole('link', { name: '配置模型' });
    expect(settingsLink).toHaveAttribute('href', resolveModelSettingsHref());
    expect(screen.getByRole('button', { name: '编辑重发' })).toBeVisible();
    expect(screen.getByRole('button', { name: '删除' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    await waitFor(() => expect(screen.queryByText('模型故障消息')).not.toBeInTheDocument());
    expect(readPendingMessages(scope)).toEqual([]);
    expect(
      screen.queryByText('已移除本地未确认消息；若服务端已受理，刷新后会同步显示'),
    ).not.toBeInTheDocument();
  });

  it('captures conversation creation failure reason cleanly on the first-message pending bubble', async () => {
    const create = vi.fn(
      async (
        _selection: unknown,
        _handoff: unknown,
        _approval: unknown,
        _effort: unknown,
        onFailure?: (failure: MessageSendFailure) => void,
      ) => {
        onFailure?.({
          status: 'rejected',
          reason: '模型服务暂不可用，请先检查模型配置',
          code: 'agent_model_unavailable',
          actionHint: 'model_settings',
        });
        return undefined;
      },
    );

    render(
      <AgentConversation
        agent={createAgentStub({
          conversationId: null,
          snapshot: null,
          create,
        })}
      />,
    );

    const textbox = screen.getByRole('textbox', { name: '给 Agent 发送消息' });
    fireEvent.change(textbox, { target: { value: '新建会话首条消息' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await screen.findByText('发送失败 · 模型服务暂不可用，请先检查模型配置');
    expect(screen.getByRole('link', { name: '配置模型' })).toBeVisible();
    expect(screen.queryByRole('status', { name: 'Agent 正在响应' })).not.toBeInTheDocument();
  });
});
