import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cn } from '@dontskb/ui/kit/cn';

const theme = readFileSync(
  fileURLToPath(new URL('../../../../../packages/ui/src/kit/theme.css', import.meta.url)),
  'utf8',
);

const nativeTokens = [
  'canvas',
  'well',
  'hairline',
  'ink',
  'ink-2',
  'ink-3',
  'amber',
  'glow',
  'glow-hover',
  'on-glow',
  'mist',
  'dusk',
  'glass',
  'glass-chrome',
  'glass-fallback',
  'glass-solid',
  'glass-clear',
  'glass-clear-solid',
  'rim-top',
  'rim-bottom',
  'rim-flat',
  'reading-surface',
  'reading-surface-solid',
  'danger-solid',
  'on-danger',
  'on-solid',
  'field-bg',
  'field-border',
];

const legacyTokens = [
  'surface',
  'subtle',
  'fg',
  'fg-muted',
  'fg-faint',
  'primary',
  'on-primary',
  'accent',
  'accent-soft',
  'accent-fg',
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
  'line-strong',
  'float-bg',
  'float-fg',
  'code-bg',
  'code-fg',
  'code-head',
  'code-muted',
];

const allTokens = [...nativeTokens, ...legacyTokens];

function block(css: string, selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('kit theme', () => {
  it('defines every Native and compatible token for light and dark', () => {
    for (const selector of [':root', '[data-theme="dark"]']) {
      const body = block(theme, selector);
      for (const name of allTokens) expect(body, `${selector} --kb-${name}`).toContain(`--kb-${name}:`);
    }
  });

  it('keeps the dark native editor and workspace on the same reading and code surfaces', () => {
    const host = readFileSync(
      fileURLToPath(new URL('../../../../editor-host/public/editor.css', import.meta.url)),
      'utf8',
    );
    const dark = block(theme, '[data-theme="dark"]');
    const editor = block(host, ':root[data-theme="dark"]');
    for (const name of [
      'reading-surface-solid',
      'ink',
      'ink-2',
      'ink-3',
      'glass-chrome',
      'hairline',
      'well',
      'code-bg',
      'code-fg',
      'code-head',
      'code-muted',
    ]) {
      const token = dark.split(`--kb-${name}: `)[1]?.split(';')[0];
      expect(token, name).toBeTruthy();
      expect(editor).toContain(`--kb-${name}: ${token};`);
    }
  });

  it('implements the Stringers Native palette, glow contrast guardrail, and radius scale', () => {
    const light = block(theme, ':root');
    expect(light).toContain('--kb-canvas: #f6f6f4');
    expect(light).toContain('--kb-well: #ecece9');
    expect(light).toContain('--kb-hairline: #dcdcd8');
    expect(light).toContain('--kb-ink: #111113');
    expect(light).toContain('--kb-ink-2: #6e6e73');
    expect(light).toContain('--kb-ink-3: #b4b4b9');
    expect(light).toContain('--kb-amber: #b4791f');
    expect(light).toContain('--kb-glow: #f2c97a');
    expect(light).toContain('--kb-on-glow: #111113');
    expect(light).toContain('--kb-mist: #dce5eb');
    expect(light).toContain('--kb-surface: var(--kb-glass-solid)');
    expect(light).toContain('--kb-primary: var(--kb-ink)');
    expect(light).toContain('--kb-accent: var(--kb-amber)');
    expect(light).toContain('--kb-danger-solid: #c2452d');
    expect(light).toContain('--kb-on-danger: #ffffff');
    expect(light).toContain('--kb-code-bg: #f3f3f0');
    expect(light).toContain('--kb-code-fg: #18181b');
    expect(light).toContain('--kb-code-head: #ecece8');
    expect(light).toContain('--kb-code-muted: #6e6e73');
    expect(light).toContain('--kb-code-keyword: #793fa0');
    expect(light).toContain('--kb-code-string: #2b6b46');
    expect(light).toContain('--kb-code-number: #9a5d10');
    expect(light).toContain('--kb-code-function: #215896');
    expect(light).toContain('--kb-code-type: #6b3fa0');
    expect(light).toContain('--kb-code-property: #a13426');
    expect(light).toContain('--kb-radius-track: 4px');
    expect(light).toContain('--kb-radius-ribbon: 8px');
    expect(light).toContain('--kb-radius-tile: 24px');
    expect(light).toContain('--kb-radius-panel: 26px');
    expect(light).toContain('--kb-radius-hero-panel: 28px');
    expect(light).toContain('--kb-radius-full: 9999px');
    expect(light).toContain('--kb-shadow-glass: 0 10px 30px rgb(17 17 19 / 0.07)');

    const dark = block(theme, '[data-theme="dark"]');
    expect(dark).toContain('--kb-canvas: #141a22');
    expect(dark).toContain('--kb-well: #394453');
    expect(dark).toContain('--kb-hairline: #424c58');
    expect(dark).toContain('--kb-ink: #eef1f4');
    expect(dark).toContain('--kb-ink-2: #bdc6d1');
    expect(dark).toContain('--kb-ink-3: #a4b3c3');
    expect(dark).toContain('--kb-amber: #e9b45c');
    expect(dark).toContain('--kb-glow: #f3cb84');
    expect(dark).toContain('--kb-on-glow: #111113');
    expect(dark).toContain('--kb-mist: #34465c');
    expect(dark).toContain('--kb-glass-solid: #2a323e');
    expect(dark).toContain('--kb-surface: var(--kb-glass-solid)');
    expect(dark).toContain('--kb-primary: var(--kb-ink)');
    expect(dark).toContain('--kb-accent: var(--kb-amber)');
    expect(dark).toContain('--kb-danger-solid: #b83b24');
    expect(dark).toContain('--kb-on-danger: #ffffff');
    expect(dark).toContain('--kb-code-bg: #171e27');
    expect(dark).toContain('--kb-code-fg: #e2eaf4');
    expect(dark).toContain('--kb-code-head: #2a333f');
    expect(dark).toContain('--kb-code-muted: #bdc6d1');
    expect(dark).toContain('--kb-code-keyword: #c8a4ed');
    expect(dark).toContain('--kb-code-string: #7cc4a0');
    expect(dark).toContain('--kb-code-number: #f3cb84');
    expect(dark).toContain('--kb-code-function: #91bcf5');
    expect(dark).toContain('--kb-code-type: #d6c5f5');
    expect(dark).toContain('--kb-code-property: #f28b82');
    expect(dark).toContain('--kb-shadow-glass: 0 8px 24px rgb(5 10 17 / 0.18)');
  });

  it('exports Native utilities and maps every token into the kb- Tailwind namespace', () => {
    for (const name of allTokens) expect(theme).toContain(`--color-kb-${name}: var(--kb-${name})`);
    for (const radius of ['track', 'ribbon', 'tile', 'panel', 'hero-panel', 'full']) {
      expect(theme).toContain(`--radius-kb-${radius}: var(--kb-radius-${radius})`);
    }
    for (const shadow of ['glass', 'segment', 'overlay']) {
      expect(theme).toContain(`--shadow-kb-${shadow}: var(--kb-shadow-${shadow})`);
    }
    for (const utility of [
      'kb-atmosphere-quiet',
      'kb-atmosphere-scenic',
      'kb-glass-panel',
      'kb-glass-clear',
      'kb-glass-chrome',
      'kb-reading-sheet',
      'kb-glass-circle',
      'kb-figure',
      'kb-tabular',
    ]) {
      expect(theme).toContain(`@utility ${utility}`);
    }
    expect(theme).toContain('--text-xs: 0.8125rem;');
    expect(theme).toContain('--text-xs--line-height: 1.5;');
  });

  it('merges conflicting Tailwind classes including new kb- radii and shadows', () => {
    expect(cn('px-2 text-kb-fg', false && 'hidden', 'px-4')).toBe('text-kb-fg px-4');
    expect(cn('bg-kb-canvas rounded-kb-ribbon', 'bg-kb-glass rounded-kb-hero-panel')).toBe(
      'bg-kb-glass rounded-kb-hero-panel',
    );
    expect(cn('rounded-kb-tile shadow-kb-glass', 'rounded-kb-hero-panel shadow-kb-overlay')).toBe(
      'rounded-kb-hero-panel shadow-kb-overlay',
    );
    expect(cn('bg-kb-glow text-kb-on-glow', 'bg-kb-glass text-kb-amber')).toBe('bg-kb-glass text-kb-amber');
  });
});
