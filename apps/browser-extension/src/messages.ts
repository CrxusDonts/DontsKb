import type { CreateCaptureInput, Identity } from '@dontskb/sdk/browser';
import { normalizeServer } from './server';
export interface CaptureBinding {
  server: string;
  identity: Identity | null;
}
export type ExtensionMessage =
  | { type: 'GET_STATUS' }
  | { type: 'LIST_JOBS' }
  | { type: 'RETRY_JOB'; id: string; expected: CaptureBinding }
  | { type: 'START_LOGIN'; server: string }
  | { type: 'LOGOUT' }
  | { type: 'CAPTURE_CURRENT_PAGE'; input: CreateCaptureInput; expected: CaptureBinding }
  | { type: 'GET_JOB'; id: string };
export type Reply<T = unknown> = { ok: true; data: T } | { ok: false; errorCode: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, allowed: string[]) {
  return Object.keys(value).every(key => allowed.includes(key));
}
function text(value: unknown, max: number) {
  return typeof value === 'string' && [...value].length <= max;
}
function url(value: unknown) {
  try {
    if (!text(value, 4096)) return false;
    const parsed = new URL(value as string);
    return ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}
export function validCapture(value: unknown): value is CreateCaptureInput {
  if (
    !object(value) ||
    !keys(value, [
      'clientOperationId',
      'rawText',
      'source',
      'sourceUrl',
      'userTitle',
      'note',
      'assetIds',
      'browserPreview',
    ]) ||
    typeof value.clientOperationId !== 'string' ||
    !uuid.test(value.clientOperationId) ||
    value.source !== 'extension' ||
    !text(value.rawText, 20000)
  )
    return false;
  if (value.sourceUrl !== undefined && !url(value.sourceUrl)) return false;
  if (value.userTitle !== undefined && !text(value.userTitle, 300)) return false;
  if (value.note !== undefined && !text(value.note, 10000)) return false;
  if (
    value.assetIds !== undefined &&
    (!Array.isArray(value.assetIds) ||
      value.assetIds.length > 20 ||
      value.assetIds.some(id => typeof id !== 'string' || !uuid.test(id)))
  )
    return false;
  if (value.browserPreview !== undefined) {
    const p = value.browserPreview;
    if (
      !object(p) ||
      !keys(p, ['title', 'description', 'siteName']) ||
      (p.title !== undefined && !text(p.title, 300)) ||
      (p.description !== undefined && !text(p.description, 2000)) ||
      (p.siteName !== undefined && !text(p.siteName, 200))
    )
      return false;
  }
  return Boolean(
    (value.rawText as string).trim() || value.sourceUrl || (Array.isArray(value.assetIds) && value.assetIds.length),
  );
}
function validBinding(value: unknown): value is CaptureBinding {
  if (
    !object(value) ||
    !keys(value, ['server', 'identity']) ||
    !text(value.server, 4096) ||
    !object(value.identity) ||
    !keys(value.identity, ['userId', 'workspaceId']) ||
    !text(value.identity.userId, 200) ||
    !value.identity.userId ||
    !text(value.identity.workspaceId, 200) ||
    !value.identity.workspaceId
  )
    return false;
  try {
    return normalizeServer(value.server as string) === value.server;
  } catch {
    return false;
  }
}
export function parseMessage(value: unknown): ExtensionMessage | null {
  if (!object(value)) return null;
  switch (value.type) {
    case 'GET_STATUS':
    case 'LIST_JOBS':
    case 'LOGOUT':
      return keys(value, ['type']) ? (value as ExtensionMessage) : null;
    case 'START_LOGIN':
      return keys(value, ['type', 'server']) && text(value.server, 4096) ? (value as ExtensionMessage) : null;
    case 'RETRY_JOB':
      return keys(value, ['type', 'id', 'expected']) &&
        typeof value.id === 'string' &&
        uuid.test(value.id) &&
        validBinding(value.expected)
        ? (value as ExtensionMessage)
        : null;
    case 'GET_JOB':
      return keys(value, ['type', 'id']) && typeof value.id === 'string' && uuid.test(value.id)
        ? (value as ExtensionMessage)
        : null;
    case 'CAPTURE_CURRENT_PAGE':
      return keys(value, ['type', 'input', 'expected']) && validCapture(value.input) && validBinding(value.expected)
        ? (value as ExtensionMessage)
        : null;
    default:
      return null;
  }
}
/** A matching extension ID alone also matches content scripts. Require our exact popup URL; an extension page opened as a tab is also trusted. */
export function trustedSender(sender: chrome.runtime.MessageSender, id: string, popupUrl: string) {
  return sender.id === id && sender.url === popupUrl;
}
export const stableError = (error: unknown) =>
  error instanceof Error &&
  [
    'INVALID_SERVER',
    'PAGE_UNAVAILABLE',
    'SELECTION_TOO_LONG',
    'JOB_NOT_FOUND',
    'JOB_ACCOUNT_MISMATCH',
    'CAPTURE_BINDING_MISMATCH',
    'LOGIN_REQUIRED',
    'SERVER_PERMISSION_REQUIRED',
    'INVALID_VERIFICATION_URL',
    'QUEUE_FULL',
    'QUEUE_VERSION_UNSUPPORTED',
    'OPERATION_CONFLICT',
  ].includes(error.message)
    ? error.message
    : 'REQUEST_FAILED';
