import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  categorizeCommits,
  findPreviousTag,
  parseConventionalCommit,
  parseReleaseTag,
} from '../../scripts/generate-release-notes.mjs';

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
const generatorScript = path.join(repositoryRoot, 'scripts/generate-release-notes.mjs');

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

async function commitFile(cwd, relPath, content, message) {
  const fullPath = path.join(cwd, relPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, 'utf8');
  git(cwd, ['add', relPath]);
  git(cwd, ['commit', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

test('parses tags across all four release tracks and rejects malformed tags', () => {
  assert.deepEqual(parseReleaseTag('flutter-macos-v0.2.42'), {
    track: 'flutter-macos',
    tag: 'flutter-macos-v0.2.42',
    version: '0.2.42',
    major: 0,
    minor: 2,
    patch: 42,
    extra: '',
    isPrerelease: false,
  });
  assert.equal(parseReleaseTag('flutter-macos-v0.2.42-abcdef123').isPrerelease, true);
  assert.equal(parseReleaseTag('android-v0.2.42').track, 'android');
  assert.equal(parseReleaseTag('v0.6.0').track, 'cli');
  assert.equal(parseReleaseTag('v0.4.1-java').version, '0.4.1-java');
  assert.equal(parseReleaseTag('browser-extension-v0.1.2.1').version, '0.1.2.1');
  assert.throws(() => parseReleaseTag('unknown-v1.0.0'), /Unsupported release tag/);
});

test('selects the previous stable tag strictly within the same release track', () => {
  const mixedTags = [
    'android-v0.2.41',
    'android-v0.2.42',
    'flutter-macos-v0.2.41',
    'flutter-macos-v0.2.42',
    'flutter-macos-v0.2.42-abcdef123',
    'v0.4.0-java',
    'v0.4.1-java',
    'v0.5.0',
    'v0.6.0',
    'browser-extension-v0.1.1',
    'browser-extension-v0.1.2',
  ];

  assert.equal(findPreviousTag(parseReleaseTag('browser-extension-v0.1.2'), mixedTags), 'browser-extension-v0.1.1');
  assert.equal(findPreviousTag(parseReleaseTag('v0.6.0'), mixedTags), 'v0.5.0');
  assert.equal(findPreviousTag(parseReleaseTag('v0.5.0'), mixedTags), 'v0.4.1-java');
  assert.equal(findPreviousTag(parseReleaseTag('flutter-macos-v0.2.42'), mixedTags), 'flutter-macos-v0.2.41');
  assert.equal(
    findPreviousTag(parseReleaseTag('flutter-macos-v0.2.42-abcdef123'), mixedTags, {
      targetSha: 'sha-new',
      tagShas: new Map([['flutter-macos-v0.2.42', 'sha-old']]),
    }),
    'flutter-macos-v0.2.42',
  );
  assert.equal(
    findPreviousTag(parseReleaseTag('flutter-macos-v0.2.42-abcdef123'), mixedTags, {
      targetSha: 'sha-same',
      tagShas: new Map([
        ['flutter-macos-v0.2.42', 'sha-same'],
        ['flutter-macos-v0.2.41', 'sha-prev'],
      ]),
    }),
    'flutter-macos-v0.2.41',
  );
});

test('categorizes Chinese Conventional Commits and filters release/test/ci noise', () => {
  const commits = [
    { sha: '111111111111', subject: 'chore(release): 发布客户端 0.2.43', body: '' },
    { sha: '222222222222', subject: 'feat(agent): 支持上下文手动压缩', body: '' },
    { sha: '333333333333', subject: 'fix(editor): 修复表格粘贴错位', body: '' },
    { sha: '444444444444', subject: 'perf(flutter): 降低启动首帧耗时', body: '' },
    {
      sha: '555555555555',
      subject: 'feat(api)!: 调整变更请求结构',
      body: 'BREAKING CHANGE: 客户端需直接提交 edits 对象。',
    },
    { sha: '666666666666', subject: 'test(web): 补充保存测试', body: '' },
    { sha: '777777777777', subject: 'Merge branch "main" into feat/x', body: '' },
  ];

  assert.equal(parseConventionalCommit(commits[0]), null);
  assert.equal(parseConventionalCommit(commits[6]), null);

  const grouped = categorizeCommits(commits);
  assert.equal(grouped.breaking.length, 1);
  assert.equal(grouped.breaking[0].breakingNote, '客户端需直接提交 edits 对象。');
  assert.equal(grouped.feat.length, 1);
  assert.equal(grouped.fix.length, 1);
  assert.equal(grouped.improve.length, 1);
  assert.equal(grouped.other.length, 0);
});

test('generates path-filtered release notes with optional highlights and --write draft flow', async t => {
  const repo = await mkdtemp(path.join(tmpdir(), 'dontskb-release-notes-'));
  t.after(() => rm(repo, { recursive: true, force: true }));

  git(repo, ['init', '-b', 'main']);
  await commitFile(repo, 'apps/cli/src/index.ts', 'export const v = 1;\n', 'feat(cli): 初始化命令行');
  git(repo, ['tag', 'v0.1.0']);
  git(repo, ['tag', 'android-v0.1.0']);

  await commitFile(repo, 'apps/flutter_client/lib/main.dart', 'void main() {}\n', 'feat(flutter): 同步暖纸主题');
  git(repo, ['tag', 'android-v0.1.1']);

  await commitFile(repo, 'apps/cli/src/update.ts', 'export const ok = true;\n', 'feat(cli): 支持自更新检查');
  await commitFile(repo, 'apps/cli/src/fix.ts', 'export const fix = true;\n', 'fix(cli): 修复路径转义');
  await commitFile(repo, 'apps/cli/package.json', '{"version":"0.2.0"}\n', 'chore(release): 发布 CLI 0.2.0');

  // 1. CLI release compares v0.1.0..HEAD (ignoring android-v0.1.1 and flutter commit).
  const autoNotes = execFileSync(process.execPath, [generatorScript, '--cwd', repo, '--tag', 'v0.2.0'], {
    encoding: 'utf8',
  });
  assert.match(autoNotes, /### ✨ 新增功能[\s\S]*\*\*CLI\*\*：支持自更新检查/);
  assert.match(autoNotes, /### 🐛 问题修复[\s\S]*\*\*CLI\*\*：修复路径转义/);
  assert.doesNotMatch(autoNotes, /同步暖纸主题/);
  assert.doesNotMatch(autoNotes, /发布 CLI 0\.2\.0/);
  assert.match(autoNotes, /compare\/v0\.1\.0\.\.\.v0\.2\.0/);

  // 2. --write creates a starter highlights draft and refuses accidental overwrite.
  execFileSync(process.execPath, [generatorScript, '--cwd', repo, '--tag', 'v0.2.0', '--write'], { encoding: 'utf8' });
  const draftPath = path.join(repo, 'docs/releases/v0.2.0.md');
  const draft = await readFile(draftPath, 'utf8');
  assert.match(draft, /## 本次亮点/);
  assert.throws(
    () => execFileSync(process.execPath, [generatorScript, '--cwd', repo, '--tag', 'v0.2.0', '--write']),
    /already exists/,
  );

  // 3. Hand-written highlights are placed above generated changes and written cleanly via --output.
  await writeFile(draftPath, '<!-- note -->\n## 本次亮点\n\n- 命令行新增一键自更新能力。\n', 'utf8');
  const outPath = path.join(repo, 'out/notes.md');
  execFileSync(process.execPath, [generatorScript, '--cwd', repo, '--tag', 'v0.2.0', '--output', outPath], {
    encoding: 'utf8',
  });
  const withHighlights = await readFile(outPath, 'utf8');
  assert.match(withHighlights, /^## 本次亮点\n\n- 命令行新增一键自更新能力。\n\n## 变更内容/);
  assert.doesNotMatch(withHighlights, /<!-- note -->/);
});

test('all four release workflows use full history, unified release notes, and consistent Latest ownership', async () => {
  const macos = await readFile(path.join(repositoryRoot, '.github/workflows/build-flutter-macos.yml'), 'utf8');
  const android = await readFile(path.join(repositoryRoot, '.github/workflows/build-mobile.yml'), 'utf8');
  const cli = await readFile(path.join(repositoryRoot, '.github/workflows/release-cli.yml'), 'utf8');
  const ext = await readFile(path.join(repositoryRoot, '.github/workflows/release-browser-extension.yml'), 'utf8');

  for (const [name, content] of [
    ['build-flutter-macos.yml', macos],
    ['build-mobile.yml', android],
    ['release-cli.yml', cli],
    ['release-browser-extension.yml', ext],
  ]) {
    assert.match(content, /fetch-depth:\s*0/, `${name} must fetch full git history for tag comparison`);
    assert.match(
      content,
      /scripts\/generate-release-notes\.mjs/,
      `${name} must generate release notes via unified script`,
    );
    assert.doesNotMatch(content, /--generate-notes/, `${name} must not rely on cross-track --generate-notes`);
  }

  // Only stable flutter-macos releases claim GitHub's Latest badge; prereleases and auxiliary tracks do not.
  assert.match(macos, /latest_flag="--latest"/);
  assert.match(macos, /latest_flag="--latest=false"/);
  assert.doesNotMatch(android, /--latest(?!=false)/);
  assert.doesNotMatch(cli, /--latest(?!=false)/);
  assert.doesNotMatch(ext, /--latest(?!=false)/);
});
