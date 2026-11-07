import { expect, it } from 'vitest';
import { assertMobileConfig, mobileLinkTarget } from '../../../src/platform/mobile-bridge';

it('accepts only supported bridge versions and HTTPS origins', () => {
  expect(() =>
    assertMobileConfig({ bridgeVersion: 1, apiOrigin: 'https://kb.example.test', version: '0.1.0' }),
  ).not.toThrow();
  for (const apiOrigin of [
    'http://kb.example.test',
    'https://owner:secret@kb.test',
    'https://kb.test/path',
    'https://kb.test?secret=1',
  ]) {
    expect(() => assertMobileConfig({ bridgeVersion: 1, apiOrigin, version: '0.1.0' })).toThrow();
  }
  expect(() => assertMobileConfig({ bridgeVersion: 2, apiOrigin: 'https://kb.test', version: '1' })).toThrow();
});

it('maps same-server links into local routes without rewriting foreign links', () => {
  expect(
    mobileLinkTarget('https://kb.test/documents/abc?block=one', 'https://kb.test', 'https://tauri.localhost'),
  ).toEqual({ kind: 'internal', href: '/documents/abc?block=one' });
  expect(mobileLinkTarget('https://other.test/documents/abc', 'https://kb.test', 'https://tauri.localhost')).toEqual({
    kind: 'external',
    href: 'https://other.test/documents/abc',
  });
  expect(mobileLinkTarget('javascript:alert(1)', 'https://kb.test', 'https://tauri.localhost')).toBeNull();
  expect(
    mobileLinkTarget('https://owner:secret@kb.test/documents/abc', 'https://kb.test', 'https://tauri.localhost'),
  ).toBeNull();
});

it('accepts Java loopback port 8080 only in the explicit local debug configuration', () => {
  expect(() =>
    assertMobileConfig({ bridgeVersion: 1, apiOrigin: 'http://127.0.0.1:8080', version: 'test', allowLocalHttp: true }),
  ).not.toThrow();
  expect(() => assertMobileConfig({ bridgeVersion: 1, apiOrigin: 'http://127.0.0.1:8080', version: 'test' })).toThrow();
  expect(() =>
    assertMobileConfig({
      bridgeVersion: 1,
      apiOrigin: 'http://127.0.0.1:30380',
      version: 'test',
      allowLocalHttp: true,
    }),
  ).toThrow();
});
