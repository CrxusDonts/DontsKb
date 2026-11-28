import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
      'styles/base.css',
      'styles/tailwind.css',
    ]);
  });

  it('CSS 总行数低于 1500 行', () => {
    const lines = cssFiles(source).reduce(
      (count, file) => count + readFileSync(file, 'utf8').trimEnd().split('\n').length,
      0,
    );
    expect(lines).toBeLessThan(1500);
  });

  it('颜色由 kb token 提供，内容自带的颜色属性只作为历史数据选择器', () => {
    const declarations = cssFiles(source)
      .map(file =>
        readFileSync(file, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/[^{}]+\{/g, '{'),
      )
      .join('\n');
    expect(declarations).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(|:\s*(?:white|black)\b/i);
    expect(declarations).not.toMatch(/var\(--(?:surface-|text-|accent|border-|status-|shadow-|space-|motion-|font-)/);
  });
});
