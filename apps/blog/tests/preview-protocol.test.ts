import { expect, it } from 'vitest';
import { acceptsPreviewMessage, validPreviewNonce } from '../src/lib/preview-protocol';

it('accepts only the configured parent, exact origin, message type and nonce', () => {
  const parent = {} as Window;
  const nonce = '11111111-2222-3333-4444-555555555555';
  const event = { source: parent, origin: 'https://app.example', data: { type: 'blog-preview', nonce } };
  const accepts = (value: typeof event) => acceptsPreviewMessage(value, parent, ['https://app.example'], nonce);
  expect(accepts(event)).toBe(true);
  expect(accepts({ ...event, source: {} as Window })).toBe(false);
  expect(accepts({ ...event, origin: 'https://evil.example' })).toBe(false);
  expect(accepts({ ...event, data: { ...event.data, type: 'other' } })).toBe(false);
  expect(accepts({ ...event, data: { ...event.data, nonce: 'x' } })).toBe(false);
  expect(validPreviewNonce('x')).toBe(false);
});
