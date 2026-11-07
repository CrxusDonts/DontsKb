import { expect, it } from 'vitest';
import { trustedPreviewOrigins } from '../src/lib/preview-origins';

it('keeps exact configured web and native parents and rejects opaque/wildcard/credential origins', () => {
  expect(
    trustedPreviewOrigins({
      APP_ORIGINS: 'https://notes.example,tauri://localhost http://tauri.localhost https://tauri.localhost',
    }),
  ).toEqual(['https://notes.example', 'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);
  expect(trustedPreviewOrigins({ APP_ORIGIN: 'http://localhost:5173' })).toEqual(['http://localhost:5173']);
  for (const APP_ORIGINS of [
    'null',
    '*',
    'https://*.example',
    'https://name:secret@notes.example',
    'https://notes.example/path',
    'tauri://other',
  ])
    expect(() => trustedPreviewOrigins({ APP_ORIGINS })).toThrow();
});
