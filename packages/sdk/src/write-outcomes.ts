import { type BackendPaths, type createBackendClient, parseBackendEnvelope } from '@dontskb/api-client';
import { SdkError } from './errors.js';

type PostPath = {
  [P in keyof BackendPaths]: BackendPaths[P]['post'] extends undefined ? never : P;
}[keyof BackendPaths];
type Recovery = NonNullable<SdkError['recovery']>;

const checkState: Recovery = { retryable: false, nextAction: '先查询目标的当前状态并核实原操作，避免重复写入。' };
const postRecovery: ReadonlyMap<string, Recovery> = new Map<PostPath, Recovery>([
  ['/api/v1/assets/uploads/{id}/complete', { retryable: true, nextAction: '请使用已保存附件ID恢复上传。' }],
  ['/api/v1/documents/{id}/edits/commit', { retryable: true, nextAction: '请用同一计划和摘要重试。' }],
  ['/api/v1/documents', { retryable: true, nextAction: '请使用同一 operationId 和文档内容重试。' }],
  ['/api/v1/captures', { retryable: true, nextAction: '请使用同一 operationId 和原始内容重试。' }],
  [
    '/api/v1/captures/{id}/promote-document',
    { retryable: true, nextAction: '请使用同一 operationId 和转正参数重试。' },
  ],
  ['/api/v1/captures/{id}/entries', { retryable: false, nextAction: '请先打开收集卡片核对追记是否已保存。' }],
  ['/api/v1/exchange/imports/confirm', { retryable: true, nextAction: '请使用同一 operationId、摘要和文件重试。' }],
  ['/api/v1/tags', checkState],
  ['/api/v1/captures/{id}/tags', checkState],
  ['/api/v1/captures/{id}/trash', checkState],
  ['/api/v1/captures/{id}/restore', checkState],
  ['/api/v1/captures/{id}/refresh-snapshot', checkState],
  ['/api/v1/captures/{id}/re-enrich', checkState],
  ['/api/v1/documents/{id}/trash', checkState],
  ['/api/v1/documents/{id}/versions', checkState],
  ['/api/v1/documents/{id}/versions/{revision}/restore', checkState],
  ['/api/v1/documents/{id}/attachments', checkState],
  ['/api/v1/documents/{id}/visit', checkState],
  ['/api/v1/trash/{id}/restore', checkState],
]);

function recoveryFor(method: string, schemaPath: string): Recovery | undefined {
  if (method === 'POST') return postRecovery.get(schemaPath);
  if (method === 'PUT' || method === 'PATCH' || method === 'DELETE') return checkState;
  return undefined;
}

/** Transport only creates this error after handing the request to fetch. */
export class DispatchedRequestError extends SdkError {}

function unknownOutcome(recovery: Recovery, status?: number) {
  return new SdkError('unknown_outcome', `提交结果未知。${recovery.nextAction}`, {
    code: 'outcome_unknown',
    recovery,
    ...(status === undefined ? {} : { status }),
  });
}

export function installWriteOutcomes(api: ReturnType<typeof createBackendClient>) {
  api.use({
    onError({ request, schemaPath, error }) {
      const recovery = recoveryFor(request.method, schemaPath);
      if (recovery && error instanceof DispatchedRequestError) throw unknownOutcome(recovery);
    },
    async onResponse({ request, schemaPath, response }) {
      const recovery = recoveryFor(request.method, schemaPath);
      if (!recovery) return;
      if (response.status >= 500) throw unknownOutcome(recovery, response.status);
      if (response.ok) {
        try {
          parseBackendEnvelope(await response.clone().json(), response.status);
        } catch {
          throw unknownOutcome(recovery, response.status);
        }
      }
    },
  });
}
