import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('builds deployable entry points, styles and icons without rendering site HTML', () => {
  const output = mkdtempSync(join(tmpdir(), 'dontskb-blog-assets-test-'));
  try {
    const build = spawnSync('corepack', ['pnpm', 'build'], {
      cwd: process.cwd(),
      env: { ...process.env, BLOG_BUILD_OUTPUT: output },
      encoding: 'utf8',
    });
    expect(build.status, build.stderr).toBe(0);
    const manifest = JSON.parse(readFileSync(join(output, '.vite/manifest.json'), 'utf8'));
    for (const key of ['src/entries/blog.ts', 'src/entries/preview.ts']) {
      expect(manifest[key].isEntry).toBe(true);
      expect(existsSync(join(output, manifest[key].file))).toBe(true);
    }
    expect(manifest['src/entries/blog.ts'].css.length).toBeGreaterThan(0);
    for (const file of manifest['src/entries/blog.ts'].css) expect(existsSync(join(output, file))).toBe(true);
    for (const icon of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png'])
      expect(existsSync(join(output, icon))).toBe(true);
    expect(existsSync(join(output, 'index.html'))).toBe(false);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}, 30_000);
