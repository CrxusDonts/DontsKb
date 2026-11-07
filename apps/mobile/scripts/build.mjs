import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mobilePreviewConfig } from './preview-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const debug = process.argv.includes('--debug');
const init = process.argv.includes('--init');
const signingDir = path.join(homedir(), '.local', 'share', 'dontskb-mobile', 'signing');
const signingFile = path.join(signingDir, 'config.json');
const env = { ...process.env };
const baseConfig = JSON.parse(readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const previewConfig = mobilePreviewConfig(baseConfig.app.security.csp, env, debug);
const macJdk = '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home';
if (env.DONTSKB_ANDROID_JAVA_HOME) env.JAVA_HOME = env.DONTSKB_ANDROID_JAVA_HOME;
else if (existsSync(macJdk)) env.JAVA_HOME = macJdk;
if (!env.JAVA_HOME) throw new Error('Set JAVA_HOME to JDK 17 for this Android build.');
const macSdk = path.join(homedir(), 'Library', 'Android', 'sdk');
if (
  (!env.ANDROID_HOME || !existsSync(path.join(env.ANDROID_HOME, 'ndk', '27.2.12479018'))) &&
  !env.NDK_HOME &&
  existsSync(path.join(macSdk, 'ndk', '27.2.12479018'))
)
  env.ANDROID_HOME = macSdk;
if (!env.ANDROID_HOME) throw new Error('Set ANDROID_HOME to the installed Android SDK.');
delete env.ANDROID_SDK_ROOT;
if (!env.NDK_HOME) env.NDK_HOME = path.join(env.ANDROID_HOME, 'ndk', '27.2.12479018');

function run(command, args, extra = {}) {
  const result = spawnSync(command, args, { cwd: root, env: { ...env, ...extra }, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Mobile build command failed with exit ${result.status ?? 1}.`);
}

if (!debug && !init && !env.DONTSKB_ANDROID_KEYSTORE) {
  if (env.CI) throw new Error('CI release builds must use the existing Android signing secrets.');
  if (!existsSync(signingFile)) {
    mkdirSync(signingDir, { recursive: true, mode: 0o700 });
    const keystore = path.join(signingDir, 'dontskb-mobile.jks');
    if (existsSync(keystore))
      throw new Error('Signing keystore exists without configuration; restore its configuration before building.');
    const password = randomBytes(32).toString('base64url');
    const config = { keystore, alias: 'dontskb-mobile', password };
    const keytool = path.join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
    run(
      keytool,
      [
        '-genkeypair',
        '-keystore',
        keystore,
        '-alias',
        config.alias,
        '-keyalg',
        'RSA',
        '-keysize',
        '3072',
        '-validity',
        '10000',
        '-storepass:env',
        'DONTSKB_KEY_PASSWORD',
        '-keypass:env',
        'DONTSKB_KEY_PASSWORD',
        '-dname',
        'CN=DontsKb Personal Android, O=DontsKb, C=CN',
      ],
      { DONTSKB_KEY_PASSWORD: password },
    );
    chmodSync(keystore, 0o600);
    writeFileSync(signingFile, `${JSON.stringify(config)}\n`, { mode: 0o600 });
  }
  const config = JSON.parse(readFileSync(signingFile, 'utf8'));
  env.DONTSKB_ANDROID_KEYSTORE = config.keystore;
  env.DONTSKB_ANDROID_KEY_ALIAS = config.alias;
  env.DONTSKB_ANDROID_STORE_PASSWORD = config.password;
  env.DONTSKB_ANDROID_KEY_PASSWORD = config.password;
}
const configDirectory = mkdtempSync(path.join(tmpdir(), 'dontskb-mobile-csp-'));
const previewConfigFile = path.join(configDirectory, 'preview.json');
const extraArgs = process.argv.slice(2).filter(arg => !['--debug', '--init'].includes(arg));
if (!init) {
  const runnerIndex = extraArgs.indexOf('--');
  extraArgs.splice(runnerIndex < 0 ? extraArgs.length : runnerIndex, 0, '--config', previewConfigFile);
}
writeFileSync(previewConfigFile, `${JSON.stringify(previewConfig)}\n`, { mode: 0o600 });
try {
  run('corepack', [
    'pnpm',
    'exec',
    'tauri',
    'android',
    init ? 'init' : 'build',
    ...(init ? ['--ci'] : ['--apk', '--target', 'aarch64', ...(debug ? ['--debug'] : [])]),
    ...extraArgs,
  ]);
  if (!debug && !init) run(process.execPath, ['scripts/export-apk.mjs']);
} finally {
  rmSync(configDirectory, { recursive: true, force: true });
}
