import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

test('desktop frontend artifact is a startup shell, not the shared workspace', () => {
  const config = JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.conf.json', 'utf8'));
  const output = resolve('apps/desktop/src-tauri', config.build.frontendDist);
  assert.equal(output, resolve('apps/desktop/dist-shell'));
  assert.ok(existsSync(`${output}/index.html`));
  const html = readFileSync(`${output}/index.html`, 'utf8');
  assert.match(html, /正在连接工作区/);
  assert.doesNotMatch(html, /id="root"/);
  const src = html.match(/<script[^>]*src="([^"]+)"/)?.[1];
  const script = readFileSync(`${output}${src}`, 'utf8');
  assert.match(script, /load_workspace/);
  assert.doesNotMatch(script, /read_session|write_session|tiptap/);
});
