import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const debug = process.argv.includes('--debug');
const env = { ...process.env };
const apiOrigin = env.DONTSKB_MOBILE_API_ORIGIN || (debug ? 'http://127.0.0.1:8080' : 'https://kb.ddonts.com');

const macJdks = [
  '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
  '/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home',
];
if (env.DONTSKB_ANDROID_JAVA_HOME) {
  env.JAVA_HOME = env.DONTSKB_ANDROID_JAVA_HOME;
} else if (!env.JAVA_HOME) {
  const foundJdk = macJdks.find(candidate => existsSync(candidate));
  if (foundJdk) {
    env.JAVA_HOME = foundJdk;
  }
}

const macSdk = path.join(homedir(), 'Library', 'Android', 'sdk');
if (!env.ANDROID_HOME && existsSync(macSdk)) {
  env.ANDROID_HOME = macSdk;
}
if (!env.ANDROID_HOME) {
  throw new Error('Set ANDROID_HOME to the installed Android SDK.');
}

const pinnedFlutter = path.join(
  homedir(),
  'Library',
  'Caches',
  'DontsKb',
  'Flutter',
  readFileSync(path.join(root, '.flutter-version'), 'utf8').trim(),
  'flutter',
  'bin',
  'flutter',
);
const flutterBin = existsSync(pinnedFlutter) ? pinnedFlutter : 'flutter';

if (!debug && !env.DONTSKB_ANDROID_KEYSTORE) {
  if (env.CI) {
    throw new Error('CI release builds must use the existing Android signing secrets.');
  }
  const signingFile = path.join(homedir(), '.local', 'share', 'dontskb-mobile', 'signing', 'config.json');
  if (!existsSync(signingFile)) {
    throw new Error(`Missing local signing config at ${signingFile}.`);
  }
  const config = JSON.parse(readFileSync(signingFile, 'utf8'));
  env.DONTSKB_ANDROID_KEYSTORE = config.keystore;
  env.DONTSKB_ANDROID_KEY_ALIAS = config.alias;
  env.DONTSKB_ANDROID_STORE_PASSWORD = config.password;
  env.DONTSKB_ANDROID_KEY_PASSWORD = config.password;
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`Command failed (${command} ${args.join(' ')}), exit ${result.status ?? 1}.`);
  }
}

run(flutterBin, [
  'build',
  'apk',
  debug ? '--debug' : '--release',
  '--target-platform',
  'android-arm64',
  `--dart-define=DONTSKB_API_ORIGIN=${apiOrigin}`,
]);

if (!debug) {
  run(process.execPath, ['scripts/export_android_apk.mjs']);
}
