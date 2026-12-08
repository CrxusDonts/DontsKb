import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderInlineMarkdown(text) {
  const codeTokens = [];
  let escaped = escapeHtml(text).replace(/`([^`]+)`/g, (_match, code) => {
    const token = `\u0000CODE${codeTokens.length}\u0000`;
    codeTokens.push(`<code>${code}</code>`);
    return token;
  });

  escaped = escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_match, label, url) => {
    return `<a href="${url}">${label}</a>`;
  });
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  return escaped.replace(/\u0000CODE(\d+)\u0000/g, (_match, idx) => codeTokens[Number(idx)] ?? '');
}

export function renderReleaseNotesHtml(markdown) {
  const lines = String(markdown ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const parts = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^<!--.*-->$/.test(line)) {
      closeList();
      continue;
    }
    if (/^<\/?(details|summary)>$/i.test(line)) {
      closeList();
      continue;
    }
    const summaryMatch = /^<summary>(.*)<\/summary>$/i.exec(line);
    if (summaryMatch) {
      closeList();
      parts.push(`<h3>${renderInlineMarkdown(summaryMatch[1].trim())}</h3>`);
      continue;
    }
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      closeList();
      const level = Math.min(4, Math.max(2, headingMatch[1].length));
      parts.push(`<h${level}>${renderInlineMarkdown(headingMatch[2].trim())}</h${level}>`);
      continue;
    }
    const listMatch = /^[-*]\s+(.+)$/.exec(line);
    if (listMatch) {
      if (!inList) {
        parts.push('<ul>');
        inList = true;
      }
      parts.push(`<li>${renderInlineMarkdown(listMatch[1].trim())}</li>`);
      continue;
    }
    closeList();
    parts.push(`<p>${renderInlineMarkdown(line)}</p>`);
  }
  closeList();

  if (parts.length === 0) return '';
  return `<style>
body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; font-size: 13px; line-height: 1.6; color: #222; margin: 0; padding: 12px 14px; }
h2, h3, h4 { margin: 12px 0 6px; font-weight: 600; line-height: 1.35; }
h2 { font-size: 14px; }
h3, h4 { font-size: 13px; }
ul { margin: 4px 0 10px; padding-left: 18px; }
li { margin: 3px 0; }
p { margin: 6px 0; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; padding: 1px 4px; border-radius: 4px; background: rgba(0, 0, 0, 0.06); }
a { color: #b45309; text-decoration: none; }
a:hover { text-decoration: underline; }
@media (prefers-color-scheme: dark) {
  body { color: #eceae4; background: transparent; }
  code { background: rgba(255, 255, 255, 0.12); }
  a { color: #f59e0b; }
}
</style>
${parts.join('\n')}`;
}

function parseCliArgs(argv) {
  const positional = [];
  let notesPath = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--notes') {
      notesPath = argv[++i] ?? '';
    } else {
      positional.push(arg);
    }
  }
  return {
    infoPlist: positional[0],
    archive: positional[1],
    output: positional[2],
    notesPath,
  };
}

function main() {
  const { infoPlist, archive, output, notesPath } = parseCliArgs(process.argv.slice(2));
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
  const notesHtml =
    notesPath && existsSync(notesPath) ? renderReleaseNotesHtml(readFileSync(notesPath, 'utf8')) : '';
  const safeCdata = notesHtml.replaceAll(']]>', ']]]]><![CDATA[>');
  const descriptionXml = safeCdata
    ? `\n      <description><![CDATA[${safeCdata}]]></description>`
    : '';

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
      <sparkle:minimumSystemVersion>${minimumOS}</sparkle:minimumSystemVersion>${descriptionXml}
      <enclosure url="${releases}/download/${tag}/${filename}" length="${statSync(archive).size}" type="application/octet-stream" sparkle:edSignature="${signature}" />
    </item>
  </channel>
</rss>
`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
