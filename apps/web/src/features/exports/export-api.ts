import { type BackendComponents, type createBackendClient } from '@dontskb/api-client';

type ApiClient = ReturnType<typeof createBackendClient>;

export interface WorkspaceExportApi {
  download(selection: ExportSelection, signal?: AbortSignal): Promise<{ filename: string; blob: Blob }>;
}

export type ExportSelection = BackendComponents['schemas']['ExchangeExportInput'];

class WorkspaceExportRequestError extends Error {}

const maximumArchiveBytes = 20 * 1024 * 1024;

function attachmentFilename(header: string | null): string {
  if (header === null) return 'dontskb-export.zip';
  const encoded = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded !== undefined) {
    try {
      const value = decodeURIComponent(encoded);
      if (value.length > 0 && !/[\\/\r\n]/.test(value)) return value;
    } catch {
      // Fall back to the regular filename or the fixed safe name.
    }
  }
  const quoted = header.match(/filename="([^"]+)"/i)?.[1];
  const plain = quoted ?? header.match(/filename=([^;]+)/i)?.[1]?.trim();
  return plain !== undefined && plain.length > 0 && !/[\\/\r\n]/.test(plain) ? plain : 'dontskb-export.zip';
}

function trustedProblemDetail(error: unknown, _status: number, code: string): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const problem = error as { code?: unknown; desc?: unknown; data?: unknown };
  if (problem.code !== code || problem.data !== null || typeof problem.desc !== 'string') return undefined;
  const detail = problem.desc.trim();
  return detail.length > 0 && detail.length <= 256 ? detail : undefined;
}

function requestError(status: number, error?: unknown): Error {
  if (status === 413) {
    const detail = trustedProblemDetail(error, 413, 'invalid_input');
    return new WorkspaceExportRequestError(
      detail === undefined
        ? '导出超过 100 个页面、100 个附件、单页 8 MiB 或 ZIP 20 MiB 上限，请减少选择页面或关闭“包含子页面”后重试。'
        : `${detail}请减少选择页面或关闭“包含子页面”后重试。`,
    );
  }
  if (status === 404) {
    return new WorkspaceExportRequestError('所选页面已不存在或已移入回收站，请刷新页面列表后重新选择。');
  }
  return new WorkspaceExportRequestError('导出失败，请重试。');
}

export function createWorkspaceExportApi(apiClient: ApiClient): WorkspaceExportApi {
  return {
    async download(selection, signal) {
      let result;
      try {
        result = await apiClient.POST('/api/v1/exchange/exports', {
          body: selection,
          parseAs: 'blob',
          ...(signal === undefined ? {} : { signal }),
        });
      } catch {
        signal?.throwIfAborted();
        throw requestError(0);
      }
      signal?.throwIfAborted();
      const contentType = result.response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
      if (
        !result.response.ok ||
        result.data === undefined ||
        !(result.data instanceof Blob) ||
        contentType !== 'application/zip'
      ) {
        throw requestError(result.response.status, result.error);
      }
      if (result.data.size > maximumArchiveBytes) {
        throw new WorkspaceExportRequestError('导出 ZIP 超过 20 MiB 上限，请减少选择页面或关闭“包含子页面”后重试。');
      }
      return {
        filename: attachmentFilename(result.response.headers.get('content-disposition')),
        blob: result.data,
      };
    },
  };
}
