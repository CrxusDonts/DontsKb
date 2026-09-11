import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createCredentialSafeApiClient,
  type CredentialSafeApiClient,
} from '../../e2e/support/credential-safe-api-client';

const accessSentinel = 'ACCESS.JWT.TRANSPORT.SENTINEL';

async function requestBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function failureMessage(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw new Error('Credential-safe API client threw a non-Error value.');
  }
  throw new Error('Expected credential-safe API client call to fail.');
}

describe('credential-safe native E2E API client', () => {
  let origin: string;
  let client: CredentialSafeApiClient;
  const server = createServer(async (request, response) => {
    if (request.url === '/api/v1/json' && request.method === 'POST') {
      const body = JSON.parse((await requestBody(request)).toString('utf8')) as unknown;
      sendJson(response, 201, {
        authorized: request.headers.authorization === `Bearer ${accessSentinel}`,
        cookieAbsent: request.headers.cookie === undefined,
        contentType: request.headers['content-type'],
        body,
      });
      return;
    }
    if (request.url === '/api/v1/upload' && request.method === 'POST') {
      const body = (await requestBody(request)).toString('utf8');
      sendJson(response, 201, {
        authorized: request.headers.authorization === `Bearer ${accessSentinel}`,
        cookieAbsent: request.headers.cookie === undefined,
        multipart: request.headers['content-type']?.startsWith('multipart/form-data; boundary=') === true,
        hasFilename: body.includes('fixture.txt'),
        hasBytes: body.includes('multipart fixture bytes'),
      });
      return;
    }
    if (request.url === '/api/v1/redirect') {
      response.writeHead(302, { location: '/api/v1/target' });
      response.end();
      return;
    }
    if (request.url === '/api/v1/bad-json') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{not-json');
      return;
    }
    sendJson(response, 200, { reached: true });
  });

  beforeAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
    client = createCredentialSafeApiClient(origin, accessSentinel);
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  });

  it('sends same-origin Bearer JSON without cookies and preserves response behavior', async () => {
    const response = await client.post('/api/v1/json', { data: { title: 'json fixture' } });

    expect(response.status()).toBe(201);
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({
      authorized: true,
      cookieAbsent: true,
      contentType: 'application/json',
      body: { title: 'json fixture' },
    });
  });

  it('sends a single-file multipart request with Bearer and no cookies', async () => {
    const response = await client.post('/api/v1/upload', {
      multipart: {
        file: {
          name: 'fixture.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('multipart fixture bytes', 'utf8'),
        },
      },
    });

    expect(response.status()).toBe(201);
    expect(await response.json()).toEqual({
      authorized: true,
      cookieAbsent: true,
      multipart: true,
      hasFilename: true,
      hasBytes: true,
    });
  });

  it('rejects non-API and foreign-origin targets before transport without exposing credentials', async () => {
    const nonApiMessage = await failureMessage(() => client.get('/private'));
    const foreignMessage = await failureMessage(() => client.get('https://foreign.example/api/v1/documents'));

    expect(nonApiMessage).toBe('Authenticated test API target must be a same-origin /api/ path.');
    expect(foreignMessage).toBe('Authenticated test API target must be a same-origin /api/ path.');
    expect([nonApiMessage, foreignMessage].every(message => !message.includes(accessSentinel))).toBe(true);
  });

  it('rejects redirects with a static credential-safe transport error', async () => {
    const message = await failureMessage(() => client.get('/api/v1/redirect'));

    expect(message).toBe('Authenticated test API request failed.');
    expect(message.includes(accessSentinel)).toBe(false);
  });

  it('replaces malformed response JSON errors with a static diagnostic', async () => {
    const response = await client.get('/api/v1/bad-json');
    const message = await failureMessage(() => response.json());

    expect(message).toBe('Authenticated test API response was not valid JSON.');
    expect(message.includes(accessSentinel)).toBe(false);
  });

  it('does not expose credentials on an actual closed-port connection failure', async () => {
    const closedPortClient = createCredentialSafeApiClient('http://127.0.0.1:1', accessSentinel);
    const message = await failureMessage(() => closedPortClient.get('/api/v1/documents'));

    expect(message).toBe('Authenticated test API request failed.');
    expect(message.includes(accessSentinel)).toBe(false);
  });
});
