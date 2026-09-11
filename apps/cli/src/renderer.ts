import { spawn } from 'node:child_process';
import { access, constants, copyFile, mkdtemp, mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { CliError } from './errors.js';

export type RenderOptions = {
  source: string;
  out?: string;
  page?: number;
  executable?: string;
  timeoutMs?: number;
  /** Overrides the PATH probe; used by tests and constrained environments. */
  searchPaths?: string[];
  env?: Record<string, string>;
  /** Aborting kills the renderer process. */
  signal?: AbortSignal;
};
export type RenderResult = { output: string; page: number; executable: string };

const DEFAULT_TIMEOUT_MS = 60_000;
const MACOS_DRAWIO_DIR = '/Applications/draw.io.app/Contents/MacOS';
const PROBE_NAMES = ['drawio', 'draw.io'];

async function isExecutableFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function resolveExecutable(options: RenderOptions): Promise<string> {
  if (options.executable !== undefined) {
    if (!(await isExecutableFile(options.executable)))
      throw new CliError('usage', `--executable is not an executable file: ${options.executable}`);
    return options.executable;
  }
  const dirs = options.searchPaths ?? [...(process.env.PATH ?? '').split(':').filter(Boolean), MACOS_DRAWIO_DIR];
  for (const dir of dirs) {
    for (const name of PROBE_NAMES) {
      const candidate = join(dir, name);
      if (await isExecutableFile(candidate)) return candidate;
    }
  }
  throw new CliError('renderer_unavailable', 'No Draw.io desktop export executable was found.', {
    nextAction: 'Install the draw.io desktop app, or pass --executable with a trusted path.',
  });
}

type RunResult = { exitCode: number; signal: NodeJS.Signals | null; diagnostic: string };

/** Runs the exporter with a strict argument array (no shell), bounded output capture and a hard timeout. */
function runRenderer(
  executable: string,
  args: string[],
  timeoutMs: number,
  env: Record<string, string> | undefined,
  signal: AbortSignal | undefined,
): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(executable, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
    });
    let output = '';
    const collect = (chunk: Buffer | string) => {
      if (output.length < 4000) output += String(chunk);
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    let settled = false;
    // The child may leave grandchildren holding the stdio pipes alive, so completion is
    // tracked on 'exit' (not 'close') and the streams are torn down on timeout.
    let timedOut = false;
    const kill = (): void => {
      child.kill('SIGKILL');
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      kill();
      rejectRun(new CliError('canceled', 'Canceled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeoutError = () =>
      new CliError('renderer_unavailable', `The renderer did not finish within ${timeoutMs} ms.`, {
        nextAction: 'Raise --timeout-ms for large diagrams, or render manually in the draw.io desktop app.',
      });
    const unavailable = (reason: string) =>
      new CliError('renderer_unavailable', reason, {
        nextAction: 'Verify the draw.io installation, or pass --executable with a trusted path.',
      });
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (timedOut) rejectRun(timeoutError());
      else rejectRun(unavailable(`The renderer could not be started: ${error.message}`));
    });
    child.on('exit', (code, exitSignal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolveRun({
        exitCode: code ?? -1,
        signal: timedOut ? 'SIGKILL' : exitSignal,
        diagnostic: output.trim().slice(0, 2000),
      });
    });
  });
}

/** Exports one page of a Draw.io source to PNG with the local desktop app. The private XML
 * never leaves the machine; the source file keeps all pages and is never modified. */
export async function renderDiagram(options: RenderOptions): Promise<RenderResult> {
  const source = resolve(options.source);
  try {
    if (!(await stat(source)).isFile()) throw new Error('not a file');
  } catch {
    throw new CliError('usage', `Diagram source is not a readable file: ${options.source}`);
  }
  const page = options.page ?? 1;
  if (!Number.isSafeInteger(page) || page < 1) throw new CliError('usage', '--page must be a positive integer.');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1)
    throw new CliError('usage', '--timeout-ms must be a positive integer.');
  const output =
    options.out !== undefined
      ? resolve(options.out)
      : join(dirname(source), `${basename(source, extname(source))}.png`);
  const executable = await resolveExecutable(options);
  const intermediateDir = await mkdtemp(join(tmpdir(), 'dontskb-render-'));
  const intermediate = join(intermediateDir, 'export.png');
  try {
    const result = await runRenderer(
      executable,
      ['-x', '-f', 'png', '-o', intermediate, '-p', String(page), source],
      timeoutMs,
      options.env,
      options.signal,
    );
    if (result.signal !== null)
      throw new CliError('renderer_unavailable', `The renderer was terminated (${result.signal}) before finishing.`, {
        nextAction: 'Raise --timeout-ms for large diagrams.',
      });
    if (result.exitCode !== 0) {
      throw new CliError('usage', `draw.io export failed with exit code ${result.exitCode}.`, {
        extra: { exitCode: result.exitCode, ...(result.diagnostic ? { output: result.diagnostic } : {}) },
        nextAction: result.diagnostic
          ? 'Check the diagram source XML; renderer output is in extra.output.'
          : 'Check the diagram source XML.',
      });
    }
    const exported = await stat(intermediate).catch(() => null);
    if (!exported) {
      throw new CliError('renderer_unavailable', 'The renderer reported success but produced no output file.', {
        ...(result.diagnostic ? { extra: { output: result.diagnostic } } : {}),
        nextAction: 'Verify the draw.io installation; try exporting the file in the draw.io desktop app.',
      });
    }
    await mkdir(dirname(output), { recursive: true });
    await copyFile(intermediate, output);
    return { output, page, executable };
  } finally {
    await rm(intermediateDir, { recursive: true, force: true }).catch(() => {});
  }
}
