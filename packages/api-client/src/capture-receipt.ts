import type { components } from './backend-schema.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** 收到成功信封还不足以清除操作号，调用方必须能用回执定位新文章。 */
export function isCapturePromoteResult(value: unknown): value is components['schemas']['CapturePromoteResult'] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'documentId' in value &&
    typeof value.documentId === 'string' &&
    uuid.test(value.documentId) &&
    'title' in value &&
    typeof value.title === 'string' &&
    value.title.trim().length > 0 &&
    Array.from(value.title).length <= 200
  );
}
