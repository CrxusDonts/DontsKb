import { BackendApiError } from '@dontskb/api-client';

export type ActionOutcome = 'acknowledged' | 'rejected' | 'unknown';

export type SendFailureActionHint = 'model_settings' | 'relogin';

export interface MessageSendFailure {
  status: 'rejected' | 'unconfirmed';
  reason: string;
  code?: string | undefined;
  actionHint?: SendFailureActionHint | undefined;
  reloadModels?: boolean | undefined;
  invalidateConversations?: boolean | undefined;
}

export interface MessageSendFailureContext {
  steer?: boolean | undefined;
  replaceTask?: boolean | undefined;
  documentDraftKind?: string | undefined;
  hasWorkflow?: boolean | undefined;
}

export type SendMessageResult =
  | { ok: true }
  | {
      ok: false;
      status: 'rejected' | 'unconfirmed';
      reason: string;
      code?: string | undefined;
      actionHint?: SendFailureActionHint | undefined;
    };

export function definitelyRejected(error: unknown) {
  return (
    error instanceof BackendApiError &&
    error.code !== 'invalid_response' &&
    ([400, 404, 409, 413].includes(error.status) ||
      ['agent_model_unavailable', 'agent_sandbox_unavailable'].includes(error.code))
  );
}

function conciseDesc(desc: string, fallback: string): string {
  const trimmed = desc.trim();
  return trimmed.length > 0 && trimmed.length <= 80 ? trimmed : fallback;
}

function isTimeoutError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false;
  return error.name === 'AbortError' || error.name === 'TimeoutError';
}

export function classifyMessageSendFailure(error: unknown, context?: MessageSendFailureContext): MessageSendFailure {
  if (error instanceof BackendApiError) {
    const code = error.code || undefined;

    if (error.code === 'invalid_response') {
      return {
        status: 'unconfirmed',
        reason: '未能确认是否送达，可重试核实',
        code: 'invalid_response',
      };
    }

    if (error.code === 'agent_model_unavailable') {
      return {
        status: 'rejected',
        reason: '模型服务暂不可用，请先检查模型配置',
        code,
        actionHint: 'model_settings',
        reloadModels: true,
      };
    }

    if (error.code === 'agent_sandbox_unavailable') {
      return {
        status: 'rejected',
        reason: '代码沙箱暂不可用，请检查 E2B 配置',
        code,
      };
    }

    if (error.status === 401 || error.code === 'unauthenticated' || error.code === 'invalid_credentials') {
      return {
        status: 'rejected',
        reason: '登录已过期，请重新登录后再试',
        code,
        actionHint: 'relogin',
      };
    }

    if (error.status === 403) {
      return {
        status: 'rejected',
        reason: '没有权限执行此操作',
        code,
      };
    }

    if (error.status === 404) {
      return {
        status: 'rejected',
        reason: '会话或引用对象不存在，请刷新后重试',
        code,
      };
    }

    if (error.status === 400) {
      return {
        status: 'rejected',
        reason: conciseDesc(error.desc, '请求内容不合法，请检查后重发'),
        code,
      };
    }

    if (error.status === 413) {
      return {
        status: 'rejected',
        reason: '内容或附件超出大小限制，请精简后再发',
        code,
      };
    }

    if (error.status === 409) {
      switch (error.code) {
        case 'operation_conflict':
          return context?.replaceTask
            ? {
                status: 'rejected',
                reason: '上一条消息状态已变化，请确认后重发',
                code,
                invalidateConversations: true,
              }
            : context?.steer
              ? { status: 'rejected', reason: '当前任务已变化，请核对后再发', code }
              : {
                  status: 'rejected',
                  reason: '会话审批模式或状态已变化，请确认后再发',
                  code,
                  invalidateConversations: true,
                };
        case 'document_revision_conflict':
          return {
            status: 'rejected',
            reason: '目标文章已更新，请重新选择后再发',
            code,
          };
        case 'revision_conflict':
          return context?.hasWorkflow
            ? { status: 'rejected', reason: '来源材料已更新，请重新选择后再发', code }
            : {
                status: 'rejected',
                reason: '模型或会话配置已变化，请确认后再发',
                code,
                reloadModels: true,
              };
        case 'agent_vision_required':
          return {
            status: 'rejected',
            reason: '当前消息包含图片，请切换到支持视觉的模型',
            code,
            actionHint: 'model_settings',
          };
        case 'agent_document_draft_scope':
          return {
            status: 'rejected',
            reason: '请按选定的文章草稿范围重新发送',
            code,
          };
        case 'agent_budget_exhausted':
          return {
            status: 'rejected',
            reason: '本次执行预算已用尽',
            code,
          };
        default:
          return {
            status: 'rejected',
            reason: conciseDesc(error.desc, '当前状态已变化，请核对后再发'),
            code,
          };
      }
    }

    if (error.status === 408) {
      return {
        status: 'unconfirmed',
        reason: '请求超时，未能确认是否送达',
        code,
      };
    }

    if (error.status === 429 || error.code === 'rate_limited') {
      return {
        status: 'unconfirmed',
        reason: '请求过于频繁，请稍后重试',
        code,
      };
    }

    if (error.status === 503 || error.code === 'dependency_unavailable') {
      return {
        status: 'unconfirmed',
        reason: '服务暂时不可用，请稍后重试',
        code,
      };
    }

    if (
      error.status === 500 ||
      error.status === 502 ||
      error.status === 504 ||
      (error.status >= 520 && error.status <= 529) ||
      (error.status >= 500 && error.status < 600)
    ) {
      return {
        status: 'unconfirmed',
        reason: '服务暂时异常，未能确认是否送达',
        code,
      };
    }

    return {
      status: 'unconfirmed',
      reason: '未能确认是否送达，可重试核实',
      code,
    };
  }

  if (isTimeoutError(error)) {
    return {
      status: 'unconfirmed',
      reason: '请求超时，未能确认是否送达',
    };
  }

  if (error instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return {
      status: 'unconfirmed',
      reason: '网络连接中断，未能确认是否送达',
    };
  }

  return {
    status: 'unconfirmed',
    reason: '未能确认是否送达，可重试核实',
  };
}
