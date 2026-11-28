import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const sourceResult = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
const sourceCommit = sourceResult.stdout?.trim();
if (sourceResult.status !== 0 || !/^[0-9a-f]{40}$/.test(sourceCommit ?? '')) {
  throw new Error('Cannot identify the Android source commit.');
}

const buildDir = path.join(root, 'build/app/outputs/apk/release');
const metadata = JSON.parse(readFileSync(path.join(buildDir, 'output-metadata.json'), 'utf8'));
if (metadata.applicationId !== 'com.ddonts.dontskb.mobile' || metadata.variantName !== 'release') {
  throw new Error('Refusing to deliver an APK for a different application or variant.');
}

const flutterApk = path.join(root, 'build/app/outputs/flutter-apk/app-release.apk');
const gradleApk = path.join(buildDir, metadata.elements[0].outputFile);
const apk = existsSync(flutterApk) ? flutterApk : gradleApk;
if (!existsSync(apk)) {
  throw new Error(`Release APK not found at ${apk}`);
}

const sdkRoot = process.env.ANDROID_HOME || path.join(homedir(), 'Library', 'Android', 'sdk');
const buildTools = path.join(sdkRoot, 'build-tools', '36.0.0');

const verify = spawnSync(path.join(buildTools, 'apksigner'), ['verify', '--verbose', '--print-certs', apk], {
  encoding: 'utf8',
});
if (verify.status !== 0) {
  throw new Error(`APK signature verification failed: ${verify.stderr || verify.stdout}`);
}
const certificateSha256 = verify.stdout.match(/certificate SHA-256 digest: ([a-f0-9]+)/)?.[1];
if (!certificateSha256) {
  throw new Error('APK signing certificate digest is missing.');
}

const alignment = spawnSync(path.join(buildTools, 'zipalign'), ['-c', '-P', '16', '-v', '4', apk], {
  stdio: 'ignore',
});
if (alignment.status !== 0) {
  throw new Error('APK 16 KiB zip alignment verification failed.');
}

const listing = spawnSync('unzip', ['-Z1', apk], { encoding: 'utf8' });
if (listing.status !== 0) {
  throw new Error('Cannot inspect native APK libraries.');
}
const libraries = listing.stdout.split('\n').filter(name => /^lib\/arm64-v8a\/[^/]+\.so$/.test(name));
if (!libraries.length) {
  throw new Error('APK contains no arm64 native library.');
}
for (const library of libraries) {
  const extracted = spawnSync('unzip', ['-p', apk, library], { maxBuffer: 100 * 1024 * 1024 });
  const elf = extracted.stdout;
  if (extracted.status !== 0 || elf.length < 64 || elf.toString('hex', 0, 6) !== '7f454c460201') {
    throw new Error('Native library must be a valid little-endian ELF64.');
  }
  const offset = Number(elf.readBigUInt64LE(32));
  const size = elf.readUInt16LE(54);
  const count = elf.readUInt16LE(56);
  if (size < 56 || !count || offset + size * count > elf.length) {
    throw new Error('Invalid ELF program headers.');
  }
  let loads = 0;
  for (let index = 0; index < count; index++) {
    const header = offset + index * size;
    if (elf.readUInt32LE(header) !== 1) continue;
    loads++;
    if (elf.readBigUInt64LE(header + 48) < 16384n) {
      throw new Error(`Native ELF LOAD alignment is below 16 KiB in ${library}.`);
    }
  }
  if (!loads) {
    throw new Error('Native library has no ELF LOAD segments.');
  }
}

const { versionName, versionCode } = metadata.elements[0];
const destination = path.join(root, 'releases', versionName);
mkdirSync(destination, { recursive: true });
const filename = `DontsKb_${versionName}_arm64.apk`;
copyFileSync(apk, path.join(destination, filename));
const sha256 = createHash('sha256').update(readFileSync(apk)).digest('hex');
writeFileSync(path.join(destination, 'SHA256SUMS'), `${sha256}  ${filename}\n`);
writeFileSync(
  path.join(destination, 'manifest.json'),
  `${JSON.stringify(
    {
      applicationId: metadata.applicationId,
      sourceCommit,
      versionName,
      versionCode,
      architecture: 'arm64-v8a',
      filename,
      sha256,
      certificateSha256,
      zipPageAlignment: 16384,
      elfPageAlignment: 16384,
    },
    null,
    2,
  )}\n`,
);
console.log(`Verified signed APK: ${path.join(destination, filename)}`);
