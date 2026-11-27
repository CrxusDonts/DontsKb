import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cn } from '@dontskb/ui/kit/cn';

const theme = readFileSync(
  fileURLToPath(new URL('../../../../../packages/ui/src/kit/theme.css', import.meta.url)),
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
  'accent',
  'accent-soft',
  'accent-fg',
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

  it('uses the confirmed Scheme 2 Light Editorial Paper palette and radii', () => {
    const light = block(theme, ':root');
    expect(light).toContain('--kb-primary: #1a1918');
    expect(light).toContain('--kb-accent: #c4573a');
    expect(light).toContain('--kb-accent-soft: #f9ede9');
    expect(light).toContain('--kb-accent-fg: #9e3e26');
    expect(light).toContain('--kb-paper: #fcfaf6');
    expect(light).toContain('--kb-sidebar: #f5f3ee');
    expect(light).toContain('--kb-panel: #f9f7f3');
    expect(light).toContain('--kb-shell-from: #f5f3ee');
    expect(light).toContain('--kb-shell-to: #fcfaf6');
    expect(light).toContain('--kb-line-strong: #ddd8ce');
    expect(light).toContain('--kb-float-bg: #1a1918');
    expect(light).toContain('--kb-code-bg: #1b1a18');
    expect(light).toContain('--kb-radius-menu-item: 8px');
    expect(light).toContain('--kb-radius-control: 10px');
    expect(light).toContain('--kb-radius-card: 14px');
    expect(light).toContain('--kb-radius-surface: 16px');
    expect(light).toContain('--kb-radius-dialog: 18px');
    expect(light).toContain('--kb-shadow-composer:');

    const dark = block(theme, '[data-theme="dark"]');
    expect(dark).toContain('--kb-primary: #f2efea');
    expect(dark).toContain('--kb-accent: #df7358');
    expect(dark).toContain('--kb-accent-soft: #2a1e1b');
    expect(dark).toContain('--kb-accent-fg: #eea08c');
    expect(dark).toContain('--kb-paper: #141312');
    expect(dark).toContain('--kb-sidebar: #100f0e');
    expect(dark).toContain('--kb-panel: #121110');
    expect(dark).toContain('--kb-line-strong: #36332e');
    expect(dark).toContain('--kb-float-bg: #24221f');
    expect(dark).toContain('--kb-code-bg: #100f0e');
    expect(dark).toContain('--kb-shadow-composer:');
  });

  it('maps every token into the kb- Tailwind namespace and preserves text-xs scale', () => {
    for (const name of allTokens) expect(theme).toContain(`--color-kb-${name}: var(--kb-${name})`);
    expect(theme).toContain('--radius-kb-dialog: var(--kb-radius-dialog)');
    expect(theme).toContain('--radius-kb-menu-item: var(--kb-radius-menu-item)');
    expect(theme).toContain('--shadow-kb-composer: var(--kb-shadow-composer)');
    expect(theme).toContain('--text-xs: 0.8125rem;');
    expect(theme).toContain('--text-xs--line-height: 1.5;');
  });

  it('merges conflicting Tailwind classes', () => {
    expect(cn('px-2 text-kb-fg', false && 'hidden', 'px-4')).toBe('text-kb-fg px-4');
    expect(cn('bg-kb-paper rounded-kb-control', 'bg-kb-sidebar rounded-kb-dialog')).toBe(
      'bg-kb-sidebar rounded-kb-dialog',
    );
  });
});
