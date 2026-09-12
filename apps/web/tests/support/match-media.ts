import { vi } from 'vitest';

export function matchMediaStub(matches: (media: string) => boolean = () => false) {
  return vi.fn().mockImplementation((media: string) => ({
    matches: matches(media),
    media,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}
