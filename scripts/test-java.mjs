import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const client = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = process.env.DONTS_BACKEND_ROOT
  ? resolve(process.env.DONTS_BACKEND_ROOT)
  : resolve(client, '..', 'DontsKb-server');
const kind = process.argv[2];
if (!['client', 'agent'].includes(kind)) throw new Error('Choose client or agent acceptance.');
const script = resolve(backend, 'scripts', kind === 'agent' ? 'test_agent.py' : 'test_client.py');
if (!existsSync(script)) throw new Error('Java backend checkout is required; set DONTS_BACKEND_ROOT.');
const child = spawn('python3', [script, '--client-root', client, ...process.argv.slice(3)], {
  cwd: backend,
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.once('error', () => {
  console.error('Java acceptance could not start.');
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
});
