import type { SaveStatus } from './save-controller';

export type DocumentOperation = 'export' | 'trash' | 'agent' | 'publish';
export type DocumentOperationBlock =
  | 'checking-draft'
  | 'draft-error'
  | 'recovery'
  | 'uploading'
  | 'conflict'
  | 'restoring'
  | 'storage-error'
  | 'not-server-saved';

export function operationBlockedMessage(reason: DocumentOperationBlock, operation: DocumentOperation): string {
  const verb =
    operation === 'publish'
      ? '发布'
      : operation === 'export'
        ? '导出'
        : operation === 'agent'
          ? '应用助手修改'
          : '移入回收站';
  switch (reason) {
    case 'checking-draft':
      return `正在检查本地草稿，暂时无法${verb}。`;
    case 'draft-error':
      return `本地草稿检查失败，请先处理后再${verb}。`;
    case 'recovery':
      return '请先处理待恢复的本地草稿。';
    case 'uploading':
      return '请先完成或移除正在上传的文件。';
    case 'conflict':
      return '请先处理保存冲突。';
    case 'restoring':
      return `历史版本正在恢复，请完成后再${verb}。`;
    case 'storage-error':
      return `本地草稿保存失败，请重试保存后再${verb}。`;
    case 'not-server-saved':
      return operation === 'trash'
        ? '当前修改尚未保存到服务器，本地草稿仍保留在此设备；请重试保存后再移入回收站。'
        : `当前修改尚未保存到服务器，请重试保存后再${verb}。`;
  }
}

// Navigation has its own durable-local-draft policy in document-departure.
// Export and trash operate on server content and require an acknowledged save.
export async function requireServerSaved(
  controller: { flush(): Promise<void>; state(): { status: SaveStatus } },
  operation: DocumentOperation,
): Promise<void> {
  await controller.flush();
  const status = controller.state().status;
  if (status !== 'saved') {
    throw new Error(
      operationBlockedMessage(
        status === 'conflict' || status === 'storage-error' ? status : 'not-server-saved',
        operation,
      ),
    );
  }
}
