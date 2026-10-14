import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

// Only the isolated debug APK and the public default debug signing identity are used.
const root = path.resolve(import.meta.dirname, '..');
const macSdk = path.join(homedir(), 'Library/Android/sdk');
const configuredSdk = process.env.ANDROID_HOME;
const sdk = configuredSdk && existsSync(path.join(configuredSdk, 'ndk/27.2.12479018')) ? configuredSdk : macSdk;
const jdk = '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home';
const env = { ...process.env, ...(existsSync(jdk) ? { JAVA_HOME: jdk } : {}) };
const source = path.join(root, 'src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk');
const destination = mkdtempSync(path.join(tmpdir(), 'dontskb-updater-fixture-'));
const strip = path.join(
  sdk,
  'ndk/27.2.12479018/toolchains/llvm/prebuilt',
  process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64',
  'bin/llvm-strip',
);
execFileSync('python3', [
  '-c',
  `
from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
import subprocess, sys
source, destination, strip = sys.argv[1:]
root = Path(destination)
with ZipFile(source) as original, ZipFile(root/'unsigned.apk', 'w', ZIP_DEFLATED) as output:
 for info in original.infolist():
  if info.filename.startswith('META-INF/'): continue
  data = original.read(info.filename)
  if info.filename.startswith('lib/') and info.filename.endswith('.so'):
   file = root/Path(info.filename).name
   file.write_bytes(data)
   subprocess.run([strip, '--strip-debug', str(file)], check=True)
   data = file.read_bytes()
  output.writestr(info.filename, data)
`,
  source,
  destination,
  strip,
]);
const tools = path.join(sdk, 'build-tools/36.0.0');
const fixture = path.join(destination, 'fixture.apk');
execFileSync(path.join(tools, 'zipalign'), ['-f', '-P', '16', '4', path.join(destination, 'unsigned.apk'), fixture], {
  env,
});
execFileSync(
  path.join(tools, 'apksigner'),
  [
    'sign',
    '--ks',
    path.join(homedir(), '.android/debug.keystore'),
    '--ks-pass',
    'pass:android',
    '--key-pass',
    'pass:android',
    '--ks-key-alias',
    'androiddebugkey',
    fixture,
  ],
  { env, stdio: 'ignore' },
);
execFileSync(path.join(tools, 'apksigner'), ['verify', fixture], { env, stdio: 'ignore' });
console.log(fixture);
