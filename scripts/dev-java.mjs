import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const client = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = process.env.DONTS_BACKEND_ROOT
  ? resolve(process.env.DONTS_BACKEND_ROOT)
  : resolve(client, '..', 'DontsKb-server');
const entry = resolve(backend, 'scripts/workspace.py');
if (!existsSync(entry)) {
  throw new Error('Java后端未找到。请设置DONTS_BACKEND_ROOT指向后端checkout，并按其开发指南初始化。');
}
// This entry never loads the old .env or starts the retired Nest server.
const child = spawn('python3', [entry, '--client-root', client, ...process.argv.slice(2)], {
  stdio: 'inherit',
  detached: true,
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.once('error', () => {
  console.error('无法启动Java工作区，请检查Python3与后端开发环境。');
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
});
