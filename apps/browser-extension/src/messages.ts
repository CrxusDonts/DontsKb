import type { CaptureInput, Identity } from '@dontskb/sdk';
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
  | { type: 'CAPTURE_CURRENT_PAGE'; input: CaptureInput; expected: CaptureBinding }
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
  return typeof value === 'string' && !/[\u0000\uD800-\uDFFF]/u.test(value) && [...value].length <= max;
}

function url(value: unknown) {
  try {
    if (!text(value, 4096) || /[\s\u0000-\u001F\u007F]/.test(value as string)) return false;
    const parsed = new URL(value as string);
    return (
      ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password && Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function validClientSnapshot(value: unknown): boolean {
  if (
    !object(value) ||
    !keys(value, ['title', 'description', 'siteName', 'author', 'coverImageUrl', 'readableMarkdown'])
  )
    return false;
  if (value.title !== undefined && !text(value.title, 300)) return false;
  if (value.description !== undefined && !text(value.description, 2000)) return false;
  if (value.siteName !== undefined && !text(value.siteName, 200)) return false;
  if (value.author !== undefined && !text(value.author, 200)) return false;
  if (value.coverImageUrl !== undefined && !url(value.coverImageUrl)) return false;
  if (
    value.readableMarkdown !== undefined &&
    (typeof value.readableMarkdown !== 'string' ||
      /[\u0000\uD800-\uDFFF]/u.test(value.readableMarkdown) ||
      value.readableMarkdown.length > 100_000)
  )
    return false;
  return true;
}

export function validCapture(value: unknown): value is CaptureInput {
  if (
    !object(value) ||
    !keys(value, [
      'clientOperationId',
      'rawText',
      'sourceUrl',
      'title',
      'entry',
      'tags',
      'assetIds',
      'clientSnapshot',
    ]) ||
    typeof value.clientOperationId !== 'string' ||
    !uuid.test(value.clientOperationId)
  )
    return false;
  if (value.rawText !== undefined && !text(value.rawText, 20000)) return false;
  if (value.sourceUrl !== undefined && !url(value.sourceUrl)) return false;
  if (value.title !== undefined && !text(value.title, 300)) return false;
  if (value.entry !== undefined && !text(value.entry, 10000)) return false;
  if (
    value.tags !== undefined &&
    (!Array.isArray(value.tags) ||
      value.tags.length > 20 ||
      value.tags.some(
        tag =>
          typeof tag !== 'string' ||
          !tag.trim() ||
          /[\s\u0000-\u001F\u007F\uD800-\uDFFF]/u.test(tag) ||
          [...tag].length > 50,
      ))
  )
    return false;
  if (
    value.assetIds !== undefined &&
    (!Array.isArray(value.assetIds) ||
      value.assetIds.length > 20 ||
      value.assetIds.some(id => typeof id !== 'string' || !uuid.test(id)))
  )
    return false;
  if (value.clientSnapshot !== undefined) {
    if (!validClientSnapshot(value.clientSnapshot)) return false;
    const hasContent = Object.values(value.clientSnapshot as Record<string, unknown>).some(
      field => typeof field === 'string' && field.trim().length > 0,
    );
    if (hasContent && value.sourceUrl === undefined) return false;
  }
  return Boolean(
    (typeof value.rawText === 'string' && value.rawText.trim()) ||
      value.sourceUrl ||
      (Array.isArray(value.assetIds) && value.assetIds.length),
  );
}

function validBinding(value: unknown): value is CaptureBinding {
  if (
    !object(value) ||
    !keys(value, ['server', 'identity']) ||
    !text(value.server, 4096) ||
    !object(value.identity) ||
    !keys(value.identity, ['id', 'username']) ||
    !text(value.identity.id, 200) ||
    !value.identity.id ||
    !text(value.identity.username, 200) ||
    !value.identity.username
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

/** 同时校验 popup 的完整 URL，避免把 content script 当作可信发送方。 */
export function trustedSender(sender: chrome.runtime.MessageSender, id: string, popupUrl: string) {
  return sender.id === id && sender.url === popupUrl;
}

export const stableError = (error: unknown) =>
  error instanceof Error &&
  [
    'INVALID_SERVER',
    'PAGE_UNAVAILABLE',
    'SELECTION_TOO_LONG',
    'ENTRY_TOO_LONG',
    'INVALID_TAG',
    'TOO_MANY_TAGS',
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
