import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const [infoPlist, archive, output] = process.argv.slice(2);
assert.ok(infoPlist && archive && output, 'Expected Info.plist, release ZIP and appcast output paths.');
const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', infoPlist], { encoding: 'utf8' }));
const repository = 'CrxusDonts/DontsKb';
const version = info.CFBundleShortVersionString;
const build = info.CFBundleVersion;
const minimumOS = info.LSMinimumSystemVersion;
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.match(build, /^[1-9]\d*$/);
assert.match(minimumOS, /^\d+(?:\.\d+){1,2}$/);
assert.equal(info.SUFeedURL, `https://raw.githubusercontent.com/${repository}/macos-updates/appcast.xml`);
assert.equal(info.SUEnableAutomaticChecks, true);
assert.equal(info.SUAllowsAutomaticUpdates, false);
assert.equal(info.SURequireSignedFeed, true);
assert.equal(info.SUVerifyUpdateBeforeExtraction, true);
const filename = basename(archive);
assert.equal(filename, `DontsKb-Flutter-${version}-macos.zip`);

const signature = process.env.DONTSKB_SPARKLE_ARCHIVE_SIGNATURE ?? '';
const rawKey = Buffer.from(info.SUPublicEDKey, 'base64');
assert.equal(rawKey.length, 32);
assert.match(signature, /^[a-zA-Z0-9+/]{86}==$/);
// RFC 8410 Ed25519 SubjectPublicKeyInfo prefix for the raw key embedded in the app.
const publicKey = createPublicKey({
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), rawKey]),
  format: 'der',
  type: 'spki',
});
assert.ok(
  verify(null, readFileSync(archive), publicKey, Buffer.from(signature, 'base64')),
  'Sparkle signed the ZIP with a different key than the app trusts.',
);

const releases = `https://github.com/${repository}/releases`;
const tag = `flutter-macos-v${version}`;
writeFileSync(
  output,
  `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>DontsKb macOS 更新</title>
    <link>${releases}</link>
    <item>
      <title>DontsKb ${version}</title>
      <link>${releases}/tag/${tag}</link>
      <sparkle:version>${build}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>${minimumOS}</sparkle:minimumSystemVersion>
      <enclosure url="${releases}/download/${tag}/${filename}" length="${statSync(archive).size}" type="application/octet-stream" sparkle:edSignature="${signature}" />
    </item>
  </channel>
</rss>
`,
);
