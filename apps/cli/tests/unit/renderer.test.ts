import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderDiagram } from '../../src/renderer.js';

let dir: string;

const FAKE = `#!/bin/sh
out=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-o" ]; then out="$a"; fi
  prev="$a"
done
printf '%s\\n' "$@" > "$RENDER_LOG"
if [ -z "$RENDER_NO_CREATE" ]; then : > "$out"; fi
if [ -n "$RENDER_SLEEP" ]; then sleep "$RENDER_SLEEP"; fi
exit \${RENDER_EXIT:-0}
`;

async function fakeExecutable(name: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, FAKE);
  await chmod(path, 0o755);
  return path;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kb-cli-render-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function source(name = 'diagram.drawio'): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, '<mxfile><diagram name="Page-1"/></mxfile>');
  return path;
}

describe('renderDiagram', () => {
  it('exports the selected page with the official argument array and moves the PNG into place', async () => {
    const exe = await fakeExecutable('drawio-fake');
    const log = join(dir, 'args.log');
    const out = join(dir, 'preview.png');
    const result = await renderDiagram({
      source: await source(),
      out,
      executable: exe,
      env: { RENDER_LOG: log },
    });
    expect(result.output).toBe(out);
    expect(result.page).toBe(1);
    const args = (await readFile(log, 'utf8')).trim().split('\n');
    expect(args).toEqual(['-x', '-f', 'png', '-o', expect.any(String), '-p', '1', join(dir, 'diagram.drawio')]);
    expect(args[4]!).not.toBe(out);
    const written = await stat(out);
    expect(written.size).toBe(0);
  });

  it('passes a chosen page and defaults --out next to the source', async () => {
    const exe = await fakeExecutable('drawio-fake');
    const log = join(dir, 'args.log');
    const result = await renderDiagram({ source: await source(), page: 3, executable: exe, env: { RENDER_LOG: log } });
    expect(result.output).toBe(join(dir, 'diagram.png'));
    const args = (await readFile(log, 'utf8')).trim().split('\n');
    expect(args.filter(entry => entry === '-p' || entry === '3')).toEqual(['-p', '3']);
  });

  it('surfaces nonzero exit status with the renderer output', async () => {
    const exe = await fakeExecutable('drawio-fake');
    await expect(
      renderDiagram({
        source: await source(),
        executable: exe,
        env: { RENDER_LOG: join(dir, 'args.log'), RENDER_EXIT: '2' },
      }),
    ).rejects.toMatchObject({ code: 'usage', extra: { exitCode: 2 } });
  });

  it('reports renderer_unavailable when the renderer succeeds but writes nothing', async () => {
    const exe = await fakeExecutable('drawio-fake');
    await expect(
      renderDiagram({
        source: await source(),
        executable: exe,
        env: { RENDER_LOG: join(dir, 'args.log'), RENDER_NO_CREATE: '1' },
      }),
    ).rejects.toMatchObject({ code: 'renderer_unavailable' });
  });

  it('kills runaway renders and reports renderer_unavailable', async () => {
    const exe = await fakeExecutable('drawio-fake');
    await expect(
      renderDiagram({
        source: await source(),
        executable: exe,
        timeoutMs: 300,
        env: { RENDER_LOG: join(dir, 'args.log'), RENDER_SLEEP: '10' },
      }),
    ).rejects.toMatchObject({ code: 'renderer_unavailable' });
  }, 10_000);

  it('requires the explicit executable to exist and probes otherwise', async () => {
    await expect(renderDiagram({ source: await source(), executable: join(dir, 'not-here') })).rejects.toMatchObject({
      code: 'usage',
    });
    await expect(renderDiagram({ source: await source(), searchPaths: [] })).rejects.toMatchObject({
      code: 'renderer_unavailable',
    });
    const missingSource = join(dir, 'absent.drawio');
    await expect(renderDiagram({ source: missingSource, executable: 'x' })).rejects.toMatchObject({ code: 'usage' });
  });
});
