import { describe, expect, it } from 'vitest';
import { createObservationContent } from '../../../../../src/modules/agent/application/agent-observation-content.js';

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

describe('observation content', () => {
  it('does not capture content when disabled', () => {
    expect(createObservationContent(false).capture({ text: 'private' })).toBeUndefined();
  });

  it('preserves readable messages, tool calls and Markdown contexts', () => {
    const value = {
      messages: [
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '你好' },
            { type: 'toolCall', id: 'call-1', name: 'read_document', arguments: { documentId: 'doc-1' } },
          ],
        },
      ],
      context: { markdown: '# 正文', view: 'markdown' },
    };
    expect(createObservationContent(true).capture(value)).toEqual({
      value,
      originalBytes: bytes(value),
      capturedBytes: bytes(value),
      truncated: false,
    });
  });

  it('omits credentials, binary, hidden reasoning and raw errors while cleaning signed URLs', () => {
    const result = createObservationContent(true).capture({
      text: 'See https://assets.example/a?part=2&X-Amz-Signature=secret&X-Amz-Credential=key',
      password: 'secret',
      authorization: 'Bearer private',
      api_key: 'private',
      refreshToken: 'private',
      nested: { clientSecret: 'secret', cookie: 'private', title: 'safe' },
      data: Buffer.from('private'),
      base64: 'cHJpdmF0ZQ==',
      image: 'cHJpdmF0ZQ==',
      error: new Error('private'),
      content: [
        { type: 'thinking', thinking: 'private' },
        { type: 'image', data: 'private', mimeType: 'image/png' },
        { type: 'text', text: 'visible' },
      ],
      inline: 'data:image/png;base64,cHJpdmF0ZQ==',
    });
    expect(result?.value).toEqual({
      text: 'See https://assets.example/a?part=2',
      nested: { title: 'safe' },
      content: [{ type: 'text', text: 'visible' }],
      inline: '[omitted binary]',
    });
    expect(JSON.stringify(result)).not.toMatch(/secret|private|cHJpdmF0ZQ/);
  });

  it('keeps valid structured JSON within 16 KiB with multibyte and escaped text', () => {
    const value = { role: 'user', content: '😀中\\\n'.repeat(10000), trailing: 'last' };
    const result = createObservationContent(true).capture(value);
    expect(result?.truncated).toBe(true);
    expect(result?.originalBytes).toBe(bytes(value));
    expect(result?.capturedBytes).toBe(bytes(result?.value));
    expect(result?.capturedBytes).toBeLessThanOrEqual(16 * 1024);
    expect(result?.value).toMatchObject({ role: 'user' });
    expect(JSON.stringify(result?.value)).not.toMatch(/\\ud[89ab][0-9a-f]{2}/i);
  });

  it('shares a 128 KiB budget across captures and stops uploading values when exhausted', () => {
    const content = createObservationContent(true);
    const results = Array.from({ length: 12 }, () => content.capture('x'.repeat(20000)));
    expect(results.reduce((total, result) => total + (result?.capturedBytes ?? 0), 0)).toBe(128 * 1024);
    expect(results[8]).toMatchObject({ originalBytes: 20002, capturedBytes: 0, truncated: true });
    expect(results[8]?.value).toBeUndefined();
  });

  it('keeps a diagnostics budget that large model inputs cannot exhaust', () => {
    const content = createObservationContent(true);
    Array.from({ length: 12 }, () => content.capture('x'.repeat(20000)));
    expect(content.capture('y'.repeat(20000))?.capturedBytes).toBe(0);
    const issues = Array.from({ length: 49 }, (_, index) => ({
      code: 'missing_block_id',
      path: ['content', index],
      message: 'addressable block requires a non-empty blockId',
    }));
    expect(content.captureDiagnostics({ code: 'content_invalid', issues })).toMatchObject({ truncated: false });
  });

  it('bounds the diagnostics budget independently and stops when it is spent', () => {
    const content = createObservationContent(true);
    const results = Array.from({ length: 4 }, () => content.captureDiagnostics('z'.repeat(20000)));
    expect(results.reduce((total, result) => total + (result?.capturedBytes ?? 0), 0)).toBe(32 * 1024);
    expect(results[2]?.capturedBytes).toBe(0);
    expect(content.capture('still available')).toMatchObject({ truncated: false });
  });
});
