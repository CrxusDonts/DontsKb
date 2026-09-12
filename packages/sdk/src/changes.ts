import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@dontskb/api-client';
import type { SdkContext } from './context.js';
import { SdkError } from './errors.js';
import type { Identity } from './session.js';

export type ChangeRequest = components['schemas']['DocumentChangeDto'];
type ChangeOperation = ChangeRequest['operations'][number];
type ChangeOperationType = ChangeOperation['type'];
export type ChangeResult = components['schemas']['DocumentChangeResponseDto'];
export type PrepareChangeInput = Omit<ChangeRequest, 'idempotencyKey'> & { documentId: string };
export type PreparedChange = Readonly<{
  requestFormatVersion: 1;
  baseUrl: string;
  userId: string;
  workspaceId: string;
  documentId: string;
  request: ChangeRequest;
  digest: string;
}>;
export interface ChangeJournal {
  save(prepared: PreparedChange): void | Promise<void>;
  markSucceeded(prepared: PreparedChange, result: ChangeResult): void | Promise<void>;
}
export class ChangeJournalError extends SdkError {
  readonly outcome: 'not_sent' | 'succeeded';
  readonly result?: ChangeResult;
  constructor(result?: ChangeResult) {
    super(
      'journal',
      result ? 'Change succeeded, but journal acknowledgement failed.' : 'Journal save failed; change was not sent.',
      {
        code: result ? 'JOURNAL_MARK_SUCCEEDED_FAILED' : 'JOURNAL_SAVE_FAILED',
      },
    );
    this.outcome = result ? 'succeeded' : 'not_sent';
    if (result) this.result = result;
  }
}
function invalid(): never {
  throw new SdkError('invalid_input', 'Invalid or mismatched prepared change.');
}
/** Identity for binding checks without a network round-trip: memory first, then the
 * persisted session record (the same identity a refresh would use). */
async function requireIdentity(ctx: SdkContext): Promise<Identity> {
  const identity = ctx.session.identity() ?? (await ctx.session.storedIdentity());
  if (!identity) throw new SdkError('session_required', 'An authenticated identity is required.');
  return identity;
}
function object(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype)
    invalid();
}
function keys(value: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid();
}
function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  object(value);
  return `{${Object.keys(value)
    .sort()
    .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(',')}}`;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function clone<T>(value: T): T {
  try {
    return JSON.parse(canonical(value)) as T;
  } catch {
    return invalid();
  }
}
function normalizedBaseUrl(value: string) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) invalid();
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}
function digest(value: Omit<PreparedChange, 'digest'>) {
  return createHash('sha256').update(canonical(value)).digest('hex');
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateRequest(value: unknown): asserts value is ChangeRequest {
  object(value);
  keys(value, ['baseRevision', 'idempotencyKey', 'operations', 'title']);
  if (
    !Number.isSafeInteger(value.baseRevision) ||
    (value.baseRevision as number) < 0 ||
    typeof value.idempotencyKey !== 'string' ||
    !uuid.test(value.idempotencyKey)
  )
    invalid();
  if (
    !Array.isArray(value.operations) ||
    value.operations.length > 100 ||
    (!value.operations.length && typeof value.title !== 'string')
  )
    invalid();
  if ('title' in value && typeof value.title !== 'string') invalid();
  const operationFields = {
    insertBlocks: ['parentBlockId', 'beforeBlockId', 'blocks'],
    replaceBlockContent: ['blockId', 'content'],
    updateBlockAttributes: ['blockId', 'attributes'],
    moveBlocks: ['blockIds', 'parentBlockId', 'beforeBlockId'],
    deleteBlocks: ['blockIds'],
    replaceImage: ['blockId', 'assetId'],
    replaceDiagram: ['blockId', 'sourceAssetId', 'previewAssetId'],
  } as const satisfies Record<ChangeOperationType, readonly string[]>;
  for (const op of value.operations) {
    object(op);
    if (typeof op.type !== 'string' || !Object.hasOwn(operationFields, op.type)) invalid();
    const fields = operationFields[op.type as ChangeOperationType];
    keys(op, ['type', ...fields]);
    for (const field of fields) {
      const entry = op[field];
      if (['blocks', 'content', 'blockIds'].includes(field)) {
        if (!Array.isArray(entry)) invalid();
      } else if (field === 'attributes') object(entry);
      else if (['parentBlockId', 'beforeBlockId'].includes(field)) {
        if (entry !== null && typeof entry !== 'string') invalid();
      } else if (typeof entry !== 'string' || !entry) invalid();
    }
  }
}

function waitForJournal<T>(action: () => T | Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new SdkError('abort', 'Change canceled.'));
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new SdkError('abort', 'Change canceled.'));
    signal.addEventListener('abort', cancel, { once: true });
    Promise.resolve()
      .then(() => {
        if (signal.aborted) throw new SdkError('abort', 'Change canceled.');
        return action();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', cancel));
  });
}

export function createChanges(ctx: SdkContext, journal?: ChangeJournal) {
  const baseUrl = normalizedBaseUrl(ctx.baseUrl);
  function restore(value: unknown): PreparedChange {
    const copy = clone(value);
    object(copy);
    keys(copy, ['requestFormatVersion', 'baseUrl', 'userId', 'workspaceId', 'documentId', 'request', 'digest']);
    if (
      copy.requestFormatVersion !== 1 ||
      copy.baseUrl !== baseUrl ||
      typeof copy.documentId !== 'string' ||
      !uuid.test(copy.documentId) ||
      typeof copy.digest !== 'string'
    )
      invalid();
    // Binding to the in-memory identity when it is already known; when it is not, the
    // caller binds before sending (prepare, preview, commit), so a fresh process can
    // still restore a prepared change saved by an earlier one.
    const known = ctx.session.identity();
    if (known && (copy.userId !== known.userId || copy.workspaceId !== known.workspaceId)) invalid();
    validateRequest(copy.request);
    const { digest: savedDigest, ...payload } = copy;
    if (savedDigest !== digest(payload as Omit<PreparedChange, 'digest'>)) invalid();
    return freeze(copy as PreparedChange);
  }
  async function prepare(input: PrepareChangeInput): Promise<PreparedChange> {
    const copy = clone(input);
    object(copy);
    keys(copy, ['documentId', 'baseRevision', 'operations', 'title']);
    const identity = await requireIdentity(ctx);
    const { documentId, ...request } = copy;
    const payload = {
      requestFormatVersion: 1 as const,
      baseUrl,
      userId: identity.userId,
      workspaceId: identity.workspaceId,
      documentId,
      request: { ...request, idempotencyKey: randomUUID() },
    };
    return restore({ ...payload, digest: digest(payload) });
  }
  async function preview(value: unknown, options: { signal?: AbortSignal } = {}): Promise<ChangeResult> {
    const prepared = restore(value);
    await bindBeforeSend(prepared);
    return ctx.call(
      api => {
        restore(prepared);
        return api.POST('/api/v1/documents/{id}/changes/preview', {
          params: { path: { id: prepared.documentId } },
          body: prepared.request,
          ...options,
        });
      },
      { ...options, retry: 'safe' },
    );
  }
  async function commit(value: unknown, options: { signal?: AbortSignal } = {}): Promise<ChangeResult> {
    const prepared = restore(value);
    await bindBeforeSend(prepared);
    const timeout = AbortSignal.timeout(ctx.timeoutMs);
    const signal = AbortSignal.any([timeout, ctx.session.signal, ...(options.signal ? [options.signal] : [])]);
    if (signal.aborted) throw new SdkError('abort', 'Change canceled.');
    if (journal) {
      try {
        await waitForJournal(() => journal.save(prepared), signal);
      } catch {
        throw new ChangeJournalError();
      }
    }
    // Saving can yield to another login/logout; validate the binding again before sending.
    restore(prepared);
    if (signal.aborted) throw new SdkError(timeout.aborted ? 'timeout' : 'abort', 'Change canceled before sending.');
    const result = await ctx.call(
      api => {
        restore(prepared);
        return api.POST('/api/v1/documents/{id}/changes', {
          params: { path: { id: prepared.documentId } },
          body: prepared.request,
          signal,
        });
      },
      { signal, retry: 'idempotent' },
    );
    if (journal) {
      try {
        await waitForJournal(() => journal.markSucceeded(prepared, result), signal);
      } catch {
        throw new ChangeJournalError(result);
      }
    }
    return result;
  }
  /** Resolves the identity (memory or persisted record) and enforces the prepared
   * change's binding before anything is written or sent. */
  async function bindBeforeSend(prepared: PreparedChange): Promise<void> {
    const identity = await requireIdentity(ctx);
    if (prepared.userId !== identity.userId || prepared.workspaceId !== identity.workspaceId) invalid();
  }
  return { prepare, restore, preview, commit, resume: commit };
}
