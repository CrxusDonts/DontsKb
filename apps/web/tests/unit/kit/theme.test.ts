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

const semanticTokens = [
  'paper',
  'sidebar',
  'panel',
  'line-strong',
  'float-bg',
  'float-fg',
  'code-bg',
  'code-fg',
  'code-head',
  'code-muted',
];

const allTokens = [...tokens, ...semanticTokens];

function block(css: string, selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('kit theme', () => {
  it('defines every token for light and dark', () => {
    for (const selector of [':root', '[data-theme="dark"]']) {
      const body = block(theme, selector);
      for (const name of allTokens) expect(body, `${selector} --kb-${name}`).toContain(`--kb-${name}:`);
    }
  });

  it('uses the confirmed Warm Editorial palette and radii', () => {
    const light = block(theme, ':root');
    expect(light).toContain('--kb-primary: #b84a39');
    expect(light).toContain('--kb-paper: #faf8f5');
    expect(light).toContain('--kb-sidebar: #f3efea');
    expect(light).toContain('--kb-panel: #f7f4ef');
    expect(light).toContain('--kb-shell-from: #f3efea');
    expect(light).toContain('--kb-shell-to: #faf8f5');
    expect(light).toContain('--kb-line-strong: #d6cec3');
    expect(light).toContain('--kb-float-bg: #24211e');
    expect(light).toContain('--kb-code-bg: #211e1b');
    expect(light).toContain('--kb-radius-control: 8px');
    expect(light).toContain('--kb-radius-card: 8px');
    expect(light).toContain('--kb-radius-surface: 10px');
    expect(light).toContain('--kb-radius-dialog: 12px');
    expect(light).toContain('--kb-radius-menu-item: 6px');

    const dark = block(theme, '[data-theme="dark"]');
    expect(dark).toContain('--kb-primary: #d46a55');
    expect(dark).toContain('--kb-paper: #191715');
    expect(dark).toContain('--kb-sidebar: #141210');
    expect(dark).toContain('--kb-panel: #161412');
    expect(dark).toContain('--kb-line-strong: #3c3630');
    expect(dark).toContain('--kb-float-bg: #2a2622');
    expect(dark).toContain('--kb-code-bg: #141210');
  });

  it('maps every token into the kb- Tailwind namespace', () => {
    for (const name of allTokens) expect(theme).toContain(`--color-kb-${name}: var(--kb-${name})`);
    expect(theme).toContain('--radius-kb-dialog: var(--kb-radius-dialog)');
    expect(theme).toContain('--radius-kb-menu-item: var(--kb-radius-menu-item)');
  });

  it('bridges legacy accent and text tokens to the kit', () => {
    expect(legacy).toMatch(/--accent:\s*var\(--kb-primary\)/);
    expect(legacy).toMatch(/--text-primary:\s*var\(--kb-fg\)/);
  });

  it('merges conflicting Tailwind classes', () => {
    expect(cn('px-2 text-kb-fg', false && 'hidden', 'px-4')).toBe('text-kb-fg px-4');
    expect(cn('bg-kb-paper rounded-kb-control', 'bg-kb-sidebar rounded-kb-dialog')).toBe(
      'bg-kb-sidebar rounded-kb-dialog',
    );
  });
});
