import {
  BackendApiError,
  type BackendAssetUploadOptions,
  type BackendComponents,
  type BackendOperations,
  backendData,
  createBackendClient,
  uploadBackendAsset,
} from '@dontskb/api-client';
import { normalizeBaseUrl } from './base-url.js';
import { SdkError } from './errors.js';

export { SdkError } from './errors.js';
export type UploadFile = { filename: string; mimeType: string; bytes: Uint8Array | Blob };
export type Identity = BackendComponents['schemas']['User'];
export type LoginResult = BackendComponents['schemas']['LoginResult'];
export type DeviceGrant = BackendComponents['schemas']['DeviceGrant'];
export class DevicePollError extends SdkError {
  constructor(
    error: BackendApiError,
    readonly retryAfterMs: number,
  ) {
    super('http', error.desc, { status: error.status, code: error.code });
  }
}
export type CaptureDetail = BackendComponents['schemas']['CaptureDetail'];
export type CaptureCard = BackendComponents['schemas']['CaptureCard'];
export type CaptureCreateResult = BackendComponents['schemas']['CaptureCreateResult'];
export type CaptureInput = BackendComponents['schemas']['CaptureCreateRequest'];
export type ClientSnapshotInput = BackendComponents['schemas']['ClientSnapshotRequest'];
export type CapturePatchInput = BackendComponents['schemas']['CapturePatchRequest'];
export type CapturePromoteInput = BackendComponents['schemas']['CapturePromoteRequest'];
export type CapturePromoteResult = BackendComponents['schemas']['CapturePromoteResult'];
export type CaptureListQuery = NonNullable<BackendOperations['listCaptures']['parameters']['query']>;
export type CaptureListPage = BackendComponents['schemas']['CaptureListPage'];
export type CaptureStats = BackendComponents['schemas']['CaptureStats'];
export type CaptureTagList = BackendComponents['schemas']['CaptureTagList'];
export type CaptureTagSummary = BackendComponents['schemas']['CaptureTagSummary'];
export type CaptureEntry = BackendComponents['schemas']['CaptureEntry'];
export type CaptureTag = BackendComponents['schemas']['CaptureTag'];
export type CaptureAsset = BackendComponents['schemas']['CaptureAsset'];
export type CaptureSnapshotSummary = BackendComponents['schemas']['CaptureSnapshotSummary'];
export type CaptureSnapshotDetail = BackendComponents['schemas']['CaptureSnapshotDetail'];
export type CaptureEnrichment = BackendComponents['schemas']['CaptureEnrichment'];
export type CaptureReceipt = Pick<CaptureCreateResult, 'id' | 'revision'>;
export type SessionRecord = LoginResult & { version: 1; protocol: 'java-opaque-v1'; origin: string; state: 'active' };
/** Java Bearer 会话有有效期；持久化时要与其他会话分开，并用原子写入和排他锁保护。 */
export interface SessionStore {
  read(): Promise<SessionRecord | null>;
  write(record: SessionRecord): Promise<void>;
  clear(): Promise<void>;
  withExclusiveLock<T>(action: () => Promise<T>): Promise<T>;
}
export interface ClientOptions {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  sessionStore?: SessionStore;
}
export type RequestSettings = {
  signal?: AbortSignal | undefined;
};
type Api = ReturnType<typeof createBackendClient>;
type Result<T> = { data?: T; error?: unknown; response: Response };
type Data<T> = T extends { data: infer D } ? D : never;
export interface ClientTransport {
  api: Api;
  anonymous: Api;
  call<T>(operation: (client: Api) => Promise<Result<T>>): Promise<Data<T>>;
}
function signalOption(settings?: RequestSettings) {
  return settings?.signal ? { signal: settings.signal } : {};
}
function committingRetryHint(method: string, path: string): string | undefined {
  if (method !== 'POST') return undefined;
  if (/^\/api\/v1\/assets\/uploads\/[^/]+\/complete$/.test(path)) return '请使用已保存附件ID恢复上传。';
  if (/^\/api\/v1\/documents\/[^/]+\/edits\/commit$/.test(path)) return '请用同一计划和摘要重试。';
  if (path === '/api/v1/captures') return '请使用同一 operationId 和原始内容重试。';
  if (/^\/api\/v1\/captures\/[^/]+\/promote-document$/.test(path)) return '请使用同一 operationId 和转正参数重试。';
  if (path === '/api/v1/documents') return '请使用同一 operationId 和文档内容重试。';
  if (path === '/api/v1/exchange/imports/confirm') return '请使用同一 operationId、摘要和文件重试。';
  return undefined;
}
function memoryStore(): SessionStore {
  let record: SessionRecord | null = null;
  let tail = Promise.resolve();
  return {
    read: async () => record,
    write: async value => {
      record = structuredClone(value);
    },
    clear: async () => {
      record = null;
    },
    withExclusiveLock(action) {
      const result = tail.then(action);
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
  };
}
function validLogin(value: unknown): value is LoginResult {
  if (!value || typeof value !== 'object') return false;
  const input = value as Partial<LoginResult>;
  return (
    typeof input.token === 'string' &&
    input.token.length > 0 &&
    input.tokenType === 'Bearer' &&
    typeof input.expiresAt === 'string' &&
    Number.isFinite(Date.parse(input.expiresAt)) &&
    !!input.user &&
    typeof input.user.id === 'string' &&
    input.user.id.length > 0 &&
    typeof input.user.username === 'string'
  );
}
function sdkError(error: unknown): never {
  if (error instanceof SdkError) throw error;
  if (error instanceof BackendApiError)
    throw new SdkError(
      error.code === 'revision_conflict'
        ? 'revision_conflict'
        : error.code === 'operation_conflict'
          ? 'idempotency_conflict'
          : 'http',
      error.desc,
      { status: error.status, code: error.code },
    );
  throw new SdkError('transport', '服务器请求失败。');
}

function createTimeoutSignal(signals: AbortSignal[], timeoutMs: number, pin?: () => unknown) {
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    void pin?.();
    timeout.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
  }, timeoutMs);
  return {
    timeout: timeout.signal,
    signal: AbortSignal.any([...signals, timeout.signal]),
    dispose: () => clearTimeout(timer),
  };
}

/** 只使用 Java 会话和接口；不读取旧 JWT、refresh、workspace 会话，也不回退到 Nest 接口。 */
export function createClient(options: ClientOptions) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const basePath = new URL(baseUrl).pathname.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
    throw new SdkError('invalid_input', 'timeoutMs无效。');
  const persistence = options.sessionStore ?? memoryStore();
  const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  let generation = 0;
  let controller = new AbortController();
  async function readSession(): Promise<SessionRecord> {
    const record = await persistence.read();
    if (
      !record ||
      record.protocol !== 'java-opaque-v1' ||
      record.version !== 1 ||
      record.origin !== baseUrl ||
      record.state !== 'active' ||
      !validLogin(record)
    ) {
      throw new SdkError('session_required', '请重新登录Java后端。');
    }
    if (Date.parse(record.expiresAt) <= Date.now()) {
      await persistence.clear();
      throw new SdkError('session_required', '会话已过期，请重新授权。');
    }
    return record;
  }
  async function transfer(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    authenticated: boolean,
  ): Promise<Response> {
    const request = new Request(input, init);
    const token = authenticated
      ? await persistence.withExclusiveLock(async () => (await readSession()).token)
      : undefined;
    let pinnedRequest: Request | undefined;
    const { timeout, signal, dispose } = createTimeoutSignal(
      [request.signal, controller.signal],
      timeoutMs,
      () => pinnedRequest,
    );
    const headers = new Headers(request.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const rawPath = new URL(request.url).pathname;
    const path = basePath && rawPath.startsWith(basePath) ? rawPath.slice(basePath.length) : rawPath;
    const retryHint = committingRetryHint(request.method, path);
    const committing = retryHint !== undefined;
    let response: Response;
    try {
      if (signal.aborted) throw new SdkError('abort', '请求尚未发送，已取消。');
      const outgoing = new Request(request, {
        headers,
        signal,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      });
      pinnedRequest = outgoing;
      try {
        response = await fetcher(outgoing);
      } catch (error) {
        if (committing)
          throw new SdkError('unknown_outcome', `提交请求已发送，结果未知；${retryHint}`, {
            code: 'outcome_unknown',
          });
        if (signal.aborted) throw new SdkError(timeout.aborted ? 'timeout' : 'abort', '请求已取消或超时。');
        return sdkError(error);
      }
    } finally {
      pinnedRequest = undefined;
      dispose();
    }
    if (committing && response.status >= 500)
      throw new SdkError('unknown_outcome', `提交请求已发送，结果未知；${retryHint}`, {
        status: response.status,
        code: 'outcome_unknown',
      });
    if (committing && response.ok) {
      try {
        const body: unknown = await response.clone().json();
        if (
          !body ||
          typeof body !== 'object' ||
          !('data' in body) ||
          !('code' in body) ||
          !('desc' in body) ||
          typeof body.code !== 'string' ||
          typeof body.desc !== 'string'
        )
          throw new Error('invalid response');
      } catch {
        throw new SdkError('unknown_outcome', `提交响应无效，结果未知；${retryHint}`, {
          code: 'outcome_unknown',
        });
      }
    }
    if (authenticated && response.status === 401)
      await persistence.withExclusiveLock(async () => {
        const current = await persistence.read();
        if (current && current.token === token && current.protocol === 'java-opaque-v1') await persistence.clear();
      });
    else if (authenticated && token) {
      const renewedExpiresAt = response.headers.get('X-Session-Expires-At');
      const parsedNext = renewedExpiresAt ? Date.parse(renewedExpiresAt) : Number.NaN;
      if (renewedExpiresAt && Number.isFinite(parsedNext) && parsedNext > Date.now()) {
        try {
          await persistence.withExclusiveLock(async () => {
            const current = await persistence.read();
            if (
              current &&
              current.token === token &&
              current.protocol === 'java-opaque-v1' &&
              current.origin === baseUrl &&
              current.state === 'active' &&
              parsedNext > Date.parse(current.expiresAt)
            ) {
              await persistence.write({ ...current, expiresAt: renewedExpiresAt });
            }
          });
        } catch {
          // 续期缓存更新失败不影响本次业务响应；下次请求仍会继续同步。
        }
      }
    }
    return response;
  }
  const api: Api = createBackendClient(baseUrl, (input, init) => transfer(input, init, true));
  const anonymous: Api = createBackendClient(baseUrl, (input, init) => transfer(input, init, false));
  async function call<T>(operation: (client: Api) => Promise<Result<T>>): Promise<Data<T>> {
    try {
      return backendData(await operation(api));
    } catch (error) {
      return sdkError(error);
    }
  }
  async function adopt(result: LoginResult): Promise<Identity> {
    if (!validLogin(result) || Date.parse(result.expiresAt) <= Date.now())
      throw new SdkError('session_required', '授权结果无效或已过期。');
    const epoch = generation;
    return persistence.withExclusiveLock(async () => {
      if (epoch !== generation) throw new SdkError('abort', '授权已取消。');
      const existing = await persistence.read();
      if (existing?.protocol === 'java-opaque-v1' && existing.origin !== baseUrl)
        throw new SdkError('session_required', '会话存储属于另一服务器。');
      await persistence.write({ version: 1, protocol: 'java-opaque-v1', origin: baseUrl, state: 'active', ...result });
      if (epoch !== generation) {
        await persistence.clear();
        throw new SdkError('abort', '授权已取消。');
      }
      return { ...result.user };
    });
  }
  const device = {
    async start(displayName: string, settings: { signal?: AbortSignal } = {}): Promise<DeviceGrant> {
      if (!displayName.trim() || [...displayName].length > 100)
        throw new SdkError('invalid_input', '设备名称应为1至100个字符。');
      try {
        const result = backendData(
          await anonymous.POST('/api/v1/auth/device/authorize', { body: { displayName }, ...settings }),
        );
        if (
          !result ||
          !/^[A-Za-z0-9_-]{43}$/.test(result.deviceCode) ||
          result.expiresIn !== 600 ||
          result.interval !== 5
        )
          throw new SdkError('transport', '设备授权响应无效。');
        for (const value of [result.verificationUri, result.verificationUriComplete]) {
          const url = new URL(value);
          if (
            !['http:', 'https:'].includes(url.protocol) ||
            url.username ||
            url.password ||
            url.hash ||
            [...url.searchParams.keys()].some(key => key !== 'user_code') ||
            value.includes(result.deviceCode)
          )
            throw new SdkError('transport', '设备授权地址无效。');
        }
        return result;
      } catch (error) {
        return sdkError(error);
      }
    },
    async pollOnce(grant: DeviceGrant, settings: { signal?: AbortSignal } = {}): Promise<Identity> {
      const epoch = generation;
      try {
        const response = await anonymous.POST('/api/v1/auth/device/token', {
          body: { deviceCode: grant.deviceCode },
          ...settings,
        });
        let login: LoginResult;
        try {
          login = backendData(response);
        } catch (error) {
          if (error instanceof BackendApiError) {
            const retry = response.response.headers.get('Retry-After');
            const duration = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : grant.interval * 1000;
            throw new DevicePollError(error, Math.max(grant.interval * 1000, Math.min(duration, 600_000)));
          }
          throw error;
        }
        if (epoch !== generation || settings.signal?.aborted) throw new SdkError('abort', '设备授权已取消。');
        return await adopt(login);
      } catch (error) {
        return sdkError(error);
      }
    },
    async awaitApproval(
      grant: DeviceGrant,
      settings: { signal?: AbortSignal; intervalMs?: number } = {},
    ): Promise<Identity> {
      const deadline = Date.now() + grant.expiresIn * 1000;
      let interval = Math.max(grant.interval * 1000, settings.intervalMs ?? 0);
      while (Date.now() < deadline) {
        const signal = AbortSignal.any([controller.signal, ...(settings.signal ? [settings.signal] : [])]);
        await new Promise<void>((resolve, reject) => {
          const abort = () => {
            clearTimeout(timer);
            reject(new SdkError('abort', '设备授权已取消。'));
          };
          const timer = setTimeout(
            () => {
              signal.removeEventListener('abort', abort);
              resolve();
            },
            Math.min(interval, deadline - Date.now()),
          );
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
        });
        if (Date.now() >= deadline) break;
        try {
          return await device.pollOnce(grant, settings);
        } catch (error) {
          if (
            !(error instanceof DevicePollError) ||
            !['authorization_pending', 'slow_down', 'rate_limited'].includes(error.code ?? '')
          )
            throw error;
          interval = Math.max(interval, error.retryAfterMs);
        }
      }
      throw new SdkError('http', '设备授权已过期，请重新登录。', { status: 400, code: 'device_authorization_expired' });
    },
  };
  const transport: ClientTransport = { api, anonymous, call };
  return Object.assign(
    {
      auth: {
        device,
        async login(input: BackendComponents['schemas']['LoginRequest']) {
          ++generation;
          controller.abort();
          controller = new AbortController();
          const epoch = generation;
          try {
            const result = backendData(await anonymous.POST('/api/v1/auth/login', { body: input }));
            if (epoch !== generation) throw new SdkError('abort', '登录已取消。');
            return adopt(result);
          } catch (error) {
            return sdkError(error);
          }
        },
        me: () => call(client => client.GET('/api/v1/auth/me')),
        async storedIdentity() {
          try {
            return await persistence.withExclusiveLock(async () => ({ ...(await readSession()).user }));
          } catch {
            return null;
          }
        },
        adopt,
        async logout() {
          ++generation;
          controller.abort();
          controller = new AbortController();
          let token: string | undefined;
          await persistence.withExclusiveLock(async () => {
            const record = await persistence.read();
            if (record?.protocol === 'java-opaque-v1' && record.origin !== baseUrl)
              throw new SdkError('session_required', '会话存储属于另一服务器。');
            if (record?.protocol === 'java-opaque-v1' && record.origin === baseUrl) token = record.token;
            await persistence.clear();
          });
          if (token) {
            const logout = createBackendClient(baseUrl, (input, init) => {
              const request = new Request(input, init);
              request.headers.set('Authorization', `Bearer ${token}`);
              return transfer(request, undefined, false);
            });
            try {
              backendData(await logout.POST('/api/v1/auth/logout'));
            } catch (error) {
              return sdkError(error);
            }
          }
        },
      },
      content: {
        read: (id: string, query: NonNullable<BackendOperations['readDocumentContent']['parameters']['query']> = {}) =>
          call(client => client.GET('/api/v1/documents/{id}/content', { params: { path: { id }, query } })),
        block: (id: string, blockId: string) =>
          call(client => client.GET('/api/v1/documents/{id}/blocks/{blockId}', { params: { path: { id, blockId } } })),
      },
      edits: {
        preview: (id: string, plan: BackendComponents['schemas']['ContentEditPlan']) =>
          call(client =>
            client.POST('/api/v1/documents/{id}/edits/preview', {
              params: { path: { id } },
              body: structuredClone(plan),
            }),
          ),
        commit: async (
          id: string,
          body: BackendComponents['schemas']['ContentEditCommitRequest'],
          settings: { signal?: AbortSignal } = {},
        ) => {
          try {
            return await call(client =>
              client.POST('/api/v1/documents/{id}/edits/commit', {
                params: { path: { id } },
                body: structuredClone(body),
                ...settings,
              }),
            );
          } catch (error) {
            if (error instanceof SdkError && error.code === 'invalid_response' && (error.status ?? 200) < 400)
              throw new SdkError('unknown_outcome', '提交响应无效，结果未知；请使用相同计划和摘要重试。', {
                code: 'outcome_unknown',
              });
            throw error;
          }
        },
      },
      documents: {
        list: () => call(client => client.GET('/api/v1/documents')),
        get: (id: string) => call(client => client.GET('/api/v1/documents/{id}', { params: { path: { id } } })),
        create: (body: BackendComponents['schemas']['CreateDocumentRequest']) =>
          call(client => client.POST('/api/v1/documents', { body })),
        save: (id: string, body: BackendComponents['schemas']['SaveDocumentRequest']) =>
          call(client => client.PUT('/api/v1/documents/{id}', { params: { path: { id } }, body })),
        tree: () => call(client => client.GET('/api/v1/document-tree')),
        move: (id: string, body: BackendComponents['schemas']['MoveDocumentTreeRequest']) =>
          call(client => client.PUT('/api/v1/document-tree/{id}/position', { params: { path: { id } }, body })),
        trash: (id: string, body: { baseRevision: number }) =>
          call(client => client.POST('/api/v1/documents/{id}/trash', { params: { path: { id } }, body })),
        restore: (id: string, body: { baseRevision: number }) =>
          call(client => client.POST('/api/v1/trash/{id}/restore', { params: { path: { id } }, body })),
        versions: (id: string, limit = 50, cursor?: string) =>
          call(client =>
            client.GET('/api/v1/documents/{id}/versions', {
              params: { path: { id }, query: { limit, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        checkpoint: (id: string, body: BackendComponents['schemas']['CheckpointRequest']) =>
          call(client => client.POST('/api/v1/documents/{id}/versions', { params: { path: { id } }, body })),
        version: (id: string, revision: number) =>
          call(client =>
            client.GET('/api/v1/documents/{id}/versions/{revision}', { params: { path: { id, revision } } }),
          ),
        restoreVersion: (id: string, revision: number, baseRevision: number) =>
          call(client =>
            client.POST('/api/v1/documents/{id}/versions/{revision}/restore', {
              params: { path: { id, revision } },
              body: { baseRevision },
            }),
          ),
        markdown: (id: string) =>
          call(client => client.GET('/api/v1/documents/{id}/markdown', { params: { path: { id } } })),
        previewMarkdown: (markdown: string) =>
          call(client => client.POST('/api/v1/documents/markdown/preview', { body: { markdown } })),
        backlinks: (id: string) =>
          call(client => client.GET('/api/v1/documents/{id}/backlinks', { params: { path: { id } } })),
        attachments: (id: string) =>
          call(client => client.GET('/api/v1/documents/{id}/attachments', { params: { path: { id } } })),
        attach: (id: string, assetId: string) =>
          call(client =>
            client.POST('/api/v1/documents/{id}/attachments', { params: { path: { id } }, body: { assetId } }),
          ),
        detach: (id: string, assetId: string) =>
          call(client =>
            client.DELETE('/api/v1/documents/{id}/attachments/{assetId}', { params: { path: { id, assetId } } }),
          ),
        outboundLinks: (id: string) =>
          call(client => client.GET('/api/v1/documents/{id}/outbound-links', { params: { path: { id } } })),
      },
      search: (query: NonNullable<BackendOperations['globalSearch']['parameters']['query']>) =>
        call(client => client.GET('/api/v1/search', { params: { query } })),
      captures: {
        create: (body: CaptureInput, settings?: RequestSettings) =>
          call(client => client.POST('/api/v1/captures', { body: structuredClone(body), ...signalOption(settings) })),
        list: (query: CaptureListQuery = {}, settings?: RequestSettings) =>
          call(client => client.GET('/api/v1/captures', { params: { query }, ...signalOption(settings) })),
        get: (id: string, settings?: RequestSettings) =>
          call(client => client.GET('/api/v1/captures/{id}', { params: { path: { id } }, ...signalOption(settings) })),
        patch: (id: string, body: CapturePatchInput, settings?: RequestSettings) =>
          call(client =>
            client.PATCH('/api/v1/captures/{id}', {
              params: { path: { id } },
              body: structuredClone(body),
              ...signalOption(settings),
            }),
          ),
        addTag: (id: string, name: string, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/tags', {
              params: { path: { id } },
              body: { name },
              ...signalOption(settings),
            }),
          ),
        removeTag: (id: string, name: string, settings?: RequestSettings) =>
          call(client =>
            client.DELETE('/api/v1/captures/{id}/tags/{name}', {
              params: { path: { id, name } },
              ...signalOption(settings),
            }),
          ),
        addEntry: (id: string, body: string, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/entries', {
              params: { path: { id } },
              body: { body },
              ...signalOption(settings),
            }),
          ),
        updateEntry: (id: string, entryId: string, body: string, settings?: RequestSettings) =>
          call(client =>
            client.PATCH('/api/v1/captures/{id}/entries/{entryId}', {
              params: { path: { id, entryId } },
              body: { body },
              ...signalOption(settings),
            }),
          ),
        deleteEntry: (id: string, entryId: string, settings?: RequestSettings) =>
          call(client =>
            client.DELETE('/api/v1/captures/{id}/entries/{entryId}', {
              params: { path: { id, entryId } },
              ...signalOption(settings),
            }),
          ),
        trash: (id: string, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/trash', { params: { path: { id } }, ...signalOption(settings) }),
          ),
        restore: (id: string, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/restore', { params: { path: { id } }, ...signalOption(settings) }),
          ),
        deletePermanently: (id: string, settings?: RequestSettings) =>
          call(client =>
            client.DELETE('/api/v1/captures/{id}', { params: { path: { id } }, ...signalOption(settings) }),
          ),
        refreshSnapshot: (id: string, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/refresh-snapshot', {
              params: { path: { id } },
              ...signalOption(settings),
            }),
          ),
        reEnrich: (id: string, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/re-enrich', { params: { path: { id } }, ...signalOption(settings) }),
          ),
        promoteToDocument: (id: string, body?: CapturePromoteInput, settings?: RequestSettings) =>
          call(client =>
            client.POST('/api/v1/captures/{id}/promote-document', {
              params: { path: { id } },
              ...(body !== undefined ? { body: structuredClone(body) } : {}),
              ...signalOption(settings),
            }),
          ),
        listTags: (settings?: RequestSettings) =>
          call(client => client.GET('/api/v1/captures/tags', signalOption(settings))),
        stats: (settings?: RequestSettings) =>
          call(client => client.GET('/api/v1/captures/stats', signalOption(settings))),
      },
      exchange: {
        preview(files: UploadFile[]) {
          const form = new FormData();
          for (const file of files) {
            const bytes = file.bytes instanceof Blob ? file.bytes : new Blob([new Uint8Array(file.bytes)]);
            form.append('files', bytes.slice(0, bytes.size, file.mimeType), file.filename);
          }
          return call(client =>
            client.POST('/api/v1/exchange/imports/preview', { body: { files: [] }, bodySerializer: () => form }),
          );
        },
        confirm(files: UploadFile[], digest: string, operationId: string) {
          const form = new FormData();
          form.append('digest', digest);
          form.append('operationId', operationId);
          for (const file of files) {
            const bytes = file.bytes instanceof Blob ? file.bytes : new Blob([new Uint8Array(file.bytes)]);
            form.append('files', bytes.slice(0, bytes.size, file.mimeType), file.filename);
          }
          return call(client =>
            client.POST('/api/v1/exchange/imports/confirm', {
              body: { files: [], digest, operationId },
              bodySerializer: () => form,
            }),
          );
        },
        operation: (operationId: string) =>
          call(client => client.GET('/api/v1/exchange/imports/{operationId}', { params: { path: { operationId } } })),
        async export(body: BackendComponents['schemas']['ExchangeExportInput']) {
          try {
            const result = await api.POST('/api/v1/exchange/exports', { body, parseAs: 'arrayBuffer' });
            if (!result.response.ok || !result.data)
              throw new SdkError('http', '导出失败。', { status: result.response.status });
            return new Uint8Array(result.data);
          } catch (error) {
            return sdkError(error);
          }
        },
      },
      assets: {
        metadata: (id: string) => call(client => client.GET('/api/v1/assets/{id}', { params: { path: { id } } })),
        async upload(input: UploadFile, settings: Omit<BackendAssetUploadOptions, 'fetch'> = {}) {
          const bytes = input.bytes instanceof Blob ? input.bytes : new Blob([new Uint8Array(input.bytes)]);
          if (!settings.resumeAssetId && bytes.size > 6 * 1024 * 1024)
            throw new SdkError('invalid_input', '附件超过 6 MiB 上传上限。');
          const { timeout, signal, dispose } = createTimeoutSignal(
            [controller.signal, ...(settings.signal ? [settings.signal] : [])],
            timeoutMs,
          );
          try {
            return await uploadBackendAsset(
              api,
              {
                fileName: input.filename,
                contentType: input.mimeType || 'application/octet-stream',
                bytes: bytes.slice(0, bytes.size, input.mimeType || 'application/octet-stream'),
              },
              { ...settings, signal, fetch: fetcher },
            );
          } catch (error) {
            if (error instanceof SdkError && error.kind === 'unknown_outcome') throw error;
            if (signal.aborted) throw new SdkError(timeout.aborted ? 'timeout' : 'abort', '附件上传已取消或超时。');
            return sdkError(error);
          } finally {
            dispose();
          }
        },
        async download(id: string) {
          try {
            const result = await api.GET('/api/v1/assets/{id}/content', {
              params: { path: { id } },
              parseAs: 'arrayBuffer',
            });
            if (!result.response.ok || !result.data)
              throw new SdkError('http', '附件下载失败。', { status: result.response.status });
            return new Uint8Array(result.data);
          } catch (error) {
            return sdkError(error);
          }
        },
      },
    },
    transport,
  );
}
export type Client = ReturnType<typeof createClient>;
export type ApiSchemas = BackendComponents['schemas'];
export type ApiOperations = BackendOperations;
