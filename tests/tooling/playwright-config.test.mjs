import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const configUrl = pathToFileURL(path.join(repositoryRoot, 'apps/web/playwright.config.ts')).href;

function cleanEnvironment(overrides = {}) {
  const environment = { ...process.env };
  delete environment.E2E_BROWSER;
  delete environment.E2E_BASE_URL;
  delete environment.E2E_IGNORE_HTTPS_ERRORS;
  return { ...environment, ...overrides };
}

async function listTests(overrides = {}) {
  return execFileAsync('corepack', ['pnpm', '--filter', '@dontskb/web', 'exec', 'playwright', 'test', '--list'], {
    cwd: repositoryRoot,
    env: cleanEnvironment(overrides),
  });
}

async function loadConfig(overrides = {}) {
  const { stdout } = await execFileAsync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `const { default: config } = await import(${JSON.stringify(configUrl)});
process.stdout.write(JSON.stringify({
  baseURL: config.use.baseURL,
  ignoreHTTPSErrors: config.use.ignoreHTTPSErrors,
  projects: config.projects.map((project) => project.name),
  trace: config.use.trace,
  screenshot: config.use.screenshot,
  projectTraces: config.projects.map((project) => project.use.trace ?? config.use.trace),
}));`,
    ],
    {
      cwd: repositoryRoot,
      env: cleanEnvironment(overrides),
    },
  );
  return JSON.parse(stdout);
}

test('lists Chromium only by default', async () => {
  const { stdout } = await listTests();
  assert.match(stdout, /\[chromium\]/);
  assert.doesNotMatch(stdout, /\[webkit\]/);
});

test('lists WebKit only when E2E_BROWSER selects it', async () => {
  const { stdout } = await listTests({ E2E_BROWSER: 'webkit' });
  assert.match(stdout, /\[webkit\]/);
  assert.doesNotMatch(stdout, /\[chromium\]/);
});

test('lists both portable browser engines when E2E_BROWSER is all', async () => {
  const { stdout } = await listTests({ E2E_BROWSER: 'all' });
  assert.match(stdout, /\[chromium\]/);
  assert.match(stdout, /\[webkit\]/);
});

test('rejects an unknown E2E_BROWSER value before running tests', async () => {
  await assert.rejects(listTests({ E2E_BROWSER: 'firefox' }), error => {
    assert.match(`${error.stdout}\n${error.stderr}`, /Unknown E2E_BROWSER value: firefox/);
    return true;
  });
});

test('keeps the localhost HTTP base URL and TLS verification defaults', async () => {
  const configuration = await loadConfig();
  assert.equal(configuration.baseURL, 'http://localhost:5173');
  assert.equal(configuration.ignoreHTTPSErrors, false);
  assert.deepEqual(configuration.projects, ['chromium']);
});

test('disables credential-bearing traces for every selected browser and retains screenshots on failure', async () => {
  const configuration = await loadConfig({ E2E_BROWSER: 'all' });
  assert.equal(configuration.trace, 'off');
  assert.deepEqual(configuration.projectTraces, ['off', 'off']);
  assert.equal(configuration.screenshot, 'only-on-failure');
});

test('allows TLS errors only through the explicit flag for a local test URL', async () => {
  assert.equal(
    (
      await loadConfig({
        E2E_BASE_URL: 'https://localhost:8443',
        E2E_IGNORE_HTTPS_ERRORS: 'true',
      })
    ).ignoreHTTPSErrors,
    true,
  );

  assert.equal(
    (
      await loadConfig({
        E2E_BASE_URL: 'https://localhost:8443',
        E2E_IGNORE_HTTPS_ERRORS: 'false',
      })
    ).ignoreHTTPSErrors,
    false,
  );
});

test('rejects disabling TLS verification for a non-local URL', async () => {
  await assert.rejects(
    loadConfig({
      E2E_BASE_URL: 'https://dontskb.example',
      E2E_IGNORE_HTTPS_ERRORS: 'true',
    }),
    error => {
      assert.match(error.stderr, /E2E_IGNORE_HTTPS_ERRORS=true is limited to local test URLs/);
      return true;
    },
  );
});
