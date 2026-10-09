import { expect, it } from 'vitest';

const runnerUrl = new URL('../../../scripts/run-agent-eval.mjs', import.meta.url);
const loadRunner = async () => import(runnerUrl.href).catch(() => ({}));

it('maps only the DeepSeek configuration and rejects a credential destination outside DeepSeek', async () => {
  const runner = await loadRunner();
  expect(typeof runner.readEvalConfiguration).toBe('function');
  expect(
    runner.readEvalConfiguration('DEEPSEEK_API_KEY="synthetic-key"\nDATABASE_URL=private\nJWT_SECRET=private', {}),
  ).toEqual({
    AGENT_EVAL_API_KEY: 'synthetic-key',
    AGENT_EVAL_BASE_URL: 'https://api.deepseek.com',
    AGENT_EVAL_MODEL_ID: 'deepseek-flash',
  });
  expect(() =>
    runner.readEvalConfiguration('DEEPSEEK_API_KEY=synthetic-key', { AGENT_EVAL_BASE_URL: 'https://evil.example' }),
  ).toThrow('invalid_provider');
});

it('requires an explicit real-model flag and bounds repetitions and aggregate work', async () => {
  const runner = await loadRunner();
  expect(typeof runner.parseEvalOptions).toBe('function');
  expect(runner.parseEvalOptions([]).real).toBe(false);
  expect(
    runner.parseEvalOptions(['--real', '--case', 'selection,three-document-synthesis', '--repetitions', '2']),
  ).toMatchObject({
    real: true,
    cases: 'selection,three-document-synthesis',
    repetitions: 2,
    maxModelRequests: 64,
    maxDurationSeconds: 1800,
  });
  expect(() => runner.parseEvalOptions(['--repetitions', '0'])).toThrow('invalid_options');
  expect(() => runner.parseEvalOptions(['--repetitions', '50'])).toThrow('invalid_options');
});

it('does not leak inherited credentials when CLI options are rejected', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const result = spawnSync(process.execPath, [fileURLToPath(runnerUrl), '--unsupported'], {
    env: { ...process.env, AGENT_EVAL_API_KEY: 'synthetic-secret-must-not-appear' },
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('invalid_options');
  expect(result.stdout + result.stderr).not.toContain('synthetic-secret-must-not-appear');
});
