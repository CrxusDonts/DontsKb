import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** Only these three settings can leave the local env file. Never shell-source it. */
export function readEvalConfiguration(content, environment = process.env) {
  const parsed = parseEnv(content);
  const apiKey = environment.AGENT_EVAL_API_KEY || parsed.DEEPSEEK_API_KEY;
  if (!apiKey) return {};
  const baseUrl = environment.AGENT_EVAL_BASE_URL || 'https://api.deepseek.com';
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('invalid_provider');
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'api.deepseek.com' ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['/', '/v1', '/v1/'].includes(url.pathname)
  )
    throw new Error('invalid_provider');
  const modelId = environment.AGENT_EVAL_MODEL_ID || 'deepseek-flash';
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(modelId)) throw new Error('invalid_model');
  return { AGENT_EVAL_API_KEY: apiKey, AGENT_EVAL_BASE_URL: baseUrl, AGENT_EVAL_MODEL_ID: modelId };
}

export function parseEvalOptions(args) {
  const options = { real: false, cases: '', repetitions: 1, maxModelRequests: 64, maxDurationSeconds: 1800 };
  const numbers = new Map([
    ['--repetitions', ['repetitions', 3]],
    ['--max-model-requests', ['maxModelRequests', 256]],
    ['--max-duration-seconds', ['maxDurationSeconds', 3600]],
  ]);
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--real') options.real = true;
    else if (flag === '--case') {
      const value = args[++index];
      if (!value || !/^[a-z-]+(?:,[a-z-]+)*$/.test(value)) throw new Error('invalid_options');
      options.cases = value;
    } else if (numbers.has(flag)) {
      const [name, limit] = numbers.get(flag);
      const value = Number(args[++index]);
      if (!Number.isInteger(value) || value < 1 || value > limit) throw new Error('invalid_options');
      options[name] = value;
    } else throw new Error('invalid_options');
  }
  return options;
}

async function main() {
  try {
    const options = parseEvalOptions(process.argv.slice(2));
    const environment = { ...process.env };
    for (const name of ['AGENT_EVAL_API_KEY', 'AGENT_EVAL_BASE_URL', 'AGENT_EVAL_MODEL_ID']) delete environment[name];
    if (options.real) {
      let content = '';
      try {
        content = readFileSync(new URL('../../../.env', import.meta.url), 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error('env_unavailable');
      }
      const configuration = readEvalConfiguration(content);
      if (!configuration.AGENT_EVAL_API_KEY) throw new Error('model_configuration_missing');
      Object.assign(environment, configuration);
    }
    Object.assign(environment, {
      AGENT_EVAL_REPETITIONS: String(options.repetitions),
      AGENT_EVAL_CASES: options.cases,
      AGENT_EVAL_MAX_MODEL_REQUESTS: String(options.maxModelRequests),
      AGENT_EVAL_MAX_DURATION_SECONDS: String(options.maxDurationSeconds),
    });
    const child = spawn(
      'corepack',
      [
        'pnpm',
        'exec',
        'vitest',
        'run',
        'tests/evals/agent-task-contract.eval.test.ts',
        'tests/evals/agent-business-harness.eval.test.ts',
        'tests/evals/agent-task-model.eval.test.ts',
        '--no-file-parallelism',
      ],
      {
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        env: environment,
        stdio: 'inherit',
      },
    );
    const stop = signal => child.kill(signal);
    process.once('SIGINT', () => stop('SIGINT'));
    process.once('SIGTERM', () => stop('SIGTERM'));
    // The tests abort their active request before this final process guard expires.
    const timer = setTimeout(() => stop('SIGTERM'), (options.maxDurationSeconds + 15) * 1000);
    timer.unref();
    const code = await new Promise(resolve => {
      child.once('error', () => resolve(1));
      child.once('exit', value => resolve(value ?? 1));
    });
    clearTimeout(timer);
    process.exitCode = code;
  } catch (error) {
    const safeCodes = new Set([
      'invalid_options',
      'invalid_provider',
      'invalid_model',
      'env_unavailable',
      'model_configuration_missing',
    ]);
    process.stderr.write(
      `Agent evaluation runner: ${safeCodes.has(error.message) ? error.message : 'runner_failed'}\n`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
