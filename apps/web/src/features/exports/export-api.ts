import { createApiClient } from '@dontskb/api-client';

type ApiClient = ReturnType<typeof createApiClient>;

export interface WorkspaceExportApi {
  download(signal?: AbortSignal): Promise<{ filename: string; blob: Blob }>;
}

class WorkspaceExportRequestError extends Error {}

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
  return plain !== undefined && plain.length > 0 && !/[\\/\r\n]/.test(plain)
    ? plain
    : 'dontskb-export.zip';
}

function requestError(status: number): Error {
  if (status === 413) {
    return new WorkspaceExportRequestError('工作区导出超过 256 MiB 上限，暂时无法下载。完整数据请使用备份工具保存。');
  }
  return new WorkspaceExportRequestError('导出失败，请重试。');
}

export function createWorkspaceExportApi(apiClient: ApiClient): WorkspaceExportApi {
  return {
    async download(signal) {
      let result;
      try {
        result = await apiClient.GET('/api/v1/exports/workspace', {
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
        !result.response.ok
        || result.data === undefined
        || !(result.data instanceof Blob)
        || contentType !== 'application/zip'
      ) {
        throw requestError(result.response.status);
      }
      return {
        filename: attachmentFilename(result.response.headers.get('content-disposition')),
        blob: result.data,
      };
    },
  };
}
