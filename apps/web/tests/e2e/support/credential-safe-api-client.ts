import { randomUUID } from 'node:crypto';

type UploadFile = {
  name: string;
  mimeType: string;
  buffer: Buffer;
};

type ApiRequestOptions = {
  data?: unknown;
  multipart?: { file: UploadFile };
};

export type CredentialSafeApiResponse = {
  status(): number;
  ok(): boolean;
  json<T = unknown>(): Promise<T>;
};

export type CredentialSafeApiClient = {
  get(path: string): Promise<CredentialSafeApiResponse>;
  post(path: string, options?: ApiRequestOptions): Promise<CredentialSafeApiResponse>;
  patch(path: string, options?: ApiRequestOptions): Promise<CredentialSafeApiResponse>;
};

function staticError(message: string): Error {
  return new Error(message);
}

function validatedOrigin(value: string): string {
  try {
    const url = new URL(value);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value) {
      return url.origin;
    }
  } catch {
    // Fall through to the credential-safe static error.
  }
  throw staticError('Authenticated test API origin must be an HTTP(S) origin.');
}

function apiUrl(origin: string, path: string): URL {
  try {
    const url = new URL(path, origin);
    if (url.origin === origin && url.pathname.startsWith('/api/')) return url;
  } catch {
    // Fall through to the credential-safe static error.
  }
  throw staticError('Authenticated test API target must be a same-origin /api/ path.');
}

function safeHeaderValue(value: string): string {
  return value.replace(/[\r\n"]/g, '_');
}

function multipartBody(file: UploadFile): { body: ArrayBuffer; contentType: string } {
  const boundary = `dontskb-e2e-${randomUUID()}`;
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeHeaderValue(file.name)}"\r\n` +
      `Content-Type: ${safeHeaderValue(file.mimeType)}\r\n\r\n`,
    'utf8',
  );
  const ending = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const bytes = new Uint8Array(Buffer.concat([preamble, file.buffer, ending]));
  return {
    body: bytes.buffer,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function responseView(response: Response): CredentialSafeApiResponse {
  return {
    status: () => response.status,
    ok: () => response.ok,
    async json<T = unknown>() {
      try {
        return (await response.json()) as T;
      } catch {
        throw staticError('Authenticated test API response was not valid JSON.');
      }
    },
  };
}

export function createCredentialSafeApiClient(
  apiOrigin: string,
  accessToken: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): CredentialSafeApiClient {
  const origin = validatedOrigin(apiOrigin);
  if (accessToken.length === 0 || /\s/.test(accessToken)) {
    throw staticError('Authenticated test API access token must be a non-empty Bearer value.');
  }

  async function request(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    options: ApiRequestOptions = {},
  ): Promise<CredentialSafeApiResponse> {
    const url = apiUrl(origin, path);
    if (options.data !== undefined && options.multipart !== undefined) {
      throw staticError('Authenticated test API request cannot combine JSON and multipart bodies.');
    }

    let body: BodyInit | undefined;
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
    try {
      if (options.multipart !== undefined) {
        const multipart = multipartBody(options.multipart.file);
        body = multipart.body;
        headers['Content-Type'] = multipart.contentType;
      } else if (options.data !== undefined) {
        body = JSON.stringify(options.data);
        headers['Content-Type'] = 'application/json';
      }
    } catch {
      throw staticError('Authenticated test API request could not be prepared.');
    }

    try {
      const requestInit: RequestInit = {
        method,
        headers,
        redirect: 'error',
      };
      if (body !== undefined) requestInit.body = body;
      const response = await fetchImpl(url, requestInit);
      return responseView(response);
    } catch {
      throw staticError('Authenticated test API request failed.');
    }
  }

  return {
    get: path => request('GET', path),
    post: (path, options) => request('POST', path, options),
    patch: (path, options) => request('PATCH', path, options),
  };
}
