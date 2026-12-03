import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const source = resolve(import.meta.dirname, '../../src');
function cssFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? cssFiles(join(directory, entry.name))
      : entry.name.endsWith('.css')
        ? [join(directory, entry.name)]
        : [],
  );
}

const themePath = 'features/personal-agent/cuelark/theme.css';
const themeFile = join(source, themePath);
const sharedStyleFiles = cssFiles(source).filter(file => file !== themeFile);

describe('Web 样式归属', () => {
  it('只保留全局、正文与设计系统入口，防止过渡覆盖重新进入组件', () => {
    expect(
      cssFiles(source)
        .map(file => file.slice(source.length + 1))
        .sort(),
    ).toEqual([
      'features/editor/editor-content.css',
      'features/editor/editor-media.css',
      'features/editor/editor-prosemirror.css',
      themePath,
      'styles/base.css',
      'styles/tailwind.css',
    ]);
  });

  it('全局与正文样式保持在原有的 1500 行预算内', () => {
    const lines = sharedStyleFiles.reduce(
      (count, file) => count + readFileSync(file, 'utf8').trimEnd().split('\n').length,
      0,
    );
    expect(lines).toBeLessThan(1500);
  });

  it('颜色由 kb token 提供，内容自带的颜色属性只作为历史数据选择器', () => {
    const declarations = sharedStyleFiles
      .map(file =>
        readFileSync(file, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/[^{}]+\{/g, '{'),
      )
      .join('\n');
    expect(declarations).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(|:\s*(?:white|black)\b/i);
    expect(declarations).not.toMatch(/var\(--(?:surface-|text-|accent|border-|status-|shadow-|space-|motion-|font-)/);
  });

  it('Cuelark 主题只在 Agent 根节点和其子元素生效', () => {
    const root = postcss.parse(readFileSync(themeFile, 'utf8'), { from: themeFile });
    const toolScope = '.cuelark-agent [data-slot="tool"]';
    const toolFont = '"Cuelark Geist Mono Variable"';
    const scopes = new Set([
      toolScope,
      '.cuelark-agent',
      '[data-theme="dark"] .cuelark-agent',
      '.cuelark-agent[data-theme="dark"]',
      '.cuelark-agent :where(button)',
      '.cuelark-agent :where(*, *::before, *::after)',
    ]);
    const faces = root.nodes.filter(node => node.type === 'atrule' && node.name === 'font-face');
    expect(faces).toHaveLength(1);
    root.walkAtRules(rule => {
      expect(rule.parent).toBe(root);
      if (rule.name === 'font-face') {
        expect(rule.params).toBe('');
        expect(rule.nodes?.map(node => node.toString())).toEqual([
          `font-family: ${toolFont}`,
          'src: url("./fonts/geist-mono-latin.woff2") format("woff2")',
          'font-weight: 100 900',
          'font-style: normal',
          'font-display: swap',
        ]);
        return;
      }
      expect(`@${rule.name} ${rule.params}`).toMatch(
        /^@(?:theme inline|layer base|(?:keyframes|utility) cue-[a-z-]+)$/,
      );
    });
    root.walkRules(rule => {
      const parent = rule.parent;
      if (parent?.type === 'atrule' && parent.name === 'keyframes') {
        expect(rule.selector).toMatch(/^\d+(?:\.\d+)?%$/);
      } else if (parent?.type === 'atrule' && parent.name === 'utility') {
        expect(rule.selector).toBe('&::before');
      } else {
        expect(parent === root || (parent?.type === 'atrule' && parent.name === 'layer')).toBe(true);
        for (const selector of rule.selectors) expect(scopes).toContain(selector);
      }
    });
    root.walkDecls(decl => {
      const parent = decl.parent;
      if (parent?.type === 'atrule' && parent.name === 'font-face') return;
      if (decl.value.includes(toolFont)) {
        expect(parent?.type === 'rule' && parent.selector).toBe(toolScope);
        expect(decl.prop).toBe('--font-mono');
      }
      if (parent?.type === 'atrule' && parent.name === 'theme') {
        // Tailwind consumes these aliases at build time. Palette values belong to the scoped selectors.
        expect(decl.prop).toMatch(/^--(?:color-|spacing-|shadow-|ease-cue$)/);
        if (decl.prop.startsWith('--color-')) {
          const role = decl.prop.slice('--color-'.length);
          expect(decl.value).toBe(`var(--${role === 'mark' ? 'cl-mark' : role})`);
        }
      } else {
        expect(parent?.type === 'rule' || (parent?.type === 'atrule' && parent.name === 'utility')).toBe(true);
      }
    });
  });
});
