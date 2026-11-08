import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cn } from '@dontskb/ui/kit/cn';

const theme = readFileSync(
  fileURLToPath(new URL('../../../../../packages/ui/src/kit/theme.css', import.meta.url)),
  'utf8',
);
const legacy = readFileSync(
  fileURLToPath(new URL('../../../../../packages/ui/src/tokens.css', import.meta.url)),
  'utf8',
);

const tokens = [
  'shell-from',
  'shell-to',
  'surface',
  'subtle',
  'fg',
  'fg-muted',
  'fg-faint',
  'primary',
  'primary-hover',
  'on-primary',
  'tint',
  'tint-fg',
  'line',
  'control',
  'ring',
  'overlay',
  'danger',
  'danger-tint',
  'warning',
  'warning-tint',
  'success',
  'success-tint',
];

function block(css: string, selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('kit theme', () => {
  it('defines every token for light and dark', () => {
    for (const selector of [':root', '[data-theme="dark"]']) {
      const body = block(theme, selector);
      for (const name of tokens) expect(body, `${selector} --kb-${name}`).toContain(`--kb-${name}:`);
    }
  });

  it('uses the confirmed sage values', () => {
    const light = block(theme, ':root');
    expect(light).toContain('--kb-primary: #3f7a5e');
    expect(light).toContain('--kb-shell-from: #dde8e1');
    expect(block(theme, '[data-theme="dark"]')).toContain('--kb-primary: #7cc4a0');
  });

  it('maps every token into the kb- Tailwind namespace', () => {
    for (const name of tokens) expect(theme).toContain(`--color-kb-${name}: var(--kb-${name})`);
  });

  it('bridges legacy accent and text tokens to the kit', () => {
    expect(legacy).toMatch(/--accent:\s*var\(--kb-primary\)/);
    expect(legacy).toMatch(/--text-primary:\s*var\(--kb-fg\)/);
  });

  it('merges conflicting Tailwind classes', () => {
    expect(cn('px-2 text-kb-fg', false && 'hidden', 'px-4')).toBe('text-kb-fg px-4');
  });
});
