import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_REPO = 'CrxusDonts/DontsKb';
const DEFAULT_API_ORIGIN = 'https://kb.ddonts.com';

export const RELEASE_TRACKS = {
  'flutter-macos': {
    label: 'DontsKb Flutter macOS',
    tagPattern: /^flutter-macos-v(\d+)\.(\d+)\.(\d+)(?:-([0-9a-f]{7,40}))?$/,
    stablePattern: /^flutter-macos-v(\d+)\.(\d+)\.(\d+)$/,
    paths: ['apps/flutter_client', 'apps/editor-host', 'packages/editor', 'backend/blog/frontend'],
  },
  android: {
    label: 'DontsKb Android',
    tagPattern: /^android-v(\d+)\.(\d+)\.(\d+)$/,
    stablePattern: /^android-v(\d+)\.(\d+)\.(\d+)$/,
    paths: ['apps/flutter_client', 'apps/editor-host', 'packages/editor', 'backend/blog/frontend'],
  },
  cli: {
    label: 'DontsKb CLI',
    tagPattern: /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/,
    stablePattern: /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/,
    paths: ['apps/cli', 'packages/sdk', 'scripts/install-cli.sh'],
  },
  'browser-extension': {
    label: 'DontsKb 浏览器扩展',
    tagPattern: /^browser-extension-v(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/,
    stablePattern: /^browser-extension-v(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/,
    paths: ['apps/browser-extension', 'packages/sdk', 'packages/ui'],
  },
};

const SCOPE_LABELS = {
  agent: 'Agent',
  api: 'API',
  assets: '附件',
  auth: '认证',
  blog: '博客',
  brand: '品牌',
  capture: '收集箱',
  captures: '收集箱',
  cli: 'CLI',
  client: '客户端',
  clients: '客户端',
  deploy: '部署',
  deps: '依赖',
  desktop: '桌面端',
  docs: '文档',
  editor: '编辑器',
  extension: '浏览器扩展',
  flutter: '客户端',
  html: 'HTML 嵌入',
  mobile: '移动端',
  ops: '运维',
  repo: '仓库',
  sdk: 'SDK',
  search: '搜索',
  settings: '设置',
  ui: '界面',
  web: 'Web',
};

export function parseReleaseTag(tag) {
  for (const [track, config] of Object.entries(RELEASE_TRACKS)) {
    const match = config.tagPattern.exec(tag);
    if (!match) continue;
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const patch = Number(match[3]);
    const extra = match[4] ?? '';
    const isPrerelease = track === 'flutter-macos' && extra.length > 0;
    const version =
      track === 'browser-extension' && extra
        ? `${major}.${minor}.${patch}.${extra}`
        : extra && !isPrerelease
          ? `${major}.${minor}.${patch}-${extra}`
          : `${major}.${minor}.${patch}`;
    return {
      track,
      tag,
      version,
      major,
      minor,
      patch,
      extra,
      isPrerelease,
    };
  }
  throw new Error(
    `Unsupported release tag "${tag}". Expected flutter-macos-vX.Y.Z, android-vX.Y.Z, vX.Y.Z, or browser-extension-vX.Y.Z.`,
  );
}

export function compareParsedVersions(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.track === 'browser-extension' && b.track === 'browser-extension') {
    return Number(a.extra || 0) - Number(b.extra || 0);
  }
  // Stable version (empty suffix) sorts higher than suffixed version (e.g. v0.4.0 > v0.4.0-java, 0.2.42 > 0.2.42-abc1234).
  if (!a.extra && b.extra) return 1;
  if (a.extra && !b.extra) return -1;
  return a.extra.localeCompare(b.extra);
}

export function findPreviousTag(parsedTag, candidateTags, { targetSha = '', tagShas = new Map() } = {}) {
  const config = RELEASE_TRACKS[parsedTag.track];
  const candidates = [];
  for (const tag of candidateTags) {
    if (tag === parsedTag.tag) continue;
    if (!config.stablePattern.test(tag)) continue;
    const parsed = parseReleaseTag(tag);
    if (parsedTag.isPrerelease) {
      // A manual prerelease tag on a commit after X.Y.Z shares base X.Y.Z before pubspec is bumped.
      const baseCmp =
        parsed.major - parsedTag.major || parsed.minor - parsedTag.minor || parsed.patch - parsedTag.patch;
      if (baseCmp > 0) continue;
      if (targetSha && tagShas.get(tag) === targetSha) continue;
    } else if (compareParsedVersions(parsed, parsedTag) >= 0) {
      continue;
    }
    candidates.push(parsed);
  }
  candidates.sort((left, right) => compareParsedVersions(right, left));
  return candidates[0]?.tag ?? null;
}

export function parseConventionalCommit(commit) {
  const subject = (commit.subject ?? '').trim();
  const body = (commit.body ?? '').trim();
  if (!subject || /^(?:Merge\b|fixup!|squash!)/.test(subject)) {
    return null;
  }

  const revertMatch = /^Revert "(.+)"$/.exec(subject);
  if (revertMatch) {
    return {
      sha: commit.sha,
      shortSha: commit.sha.slice(0, 7),
      type: 'revert',
      scope: '',
      breaking: false,
      breakingNote: '',
      summary: `回退：${revertMatch[1]}`,
    };
  }

  const headerMatch =
    /^(feat|fix|refactor|perf|docs|test|build|ci|chore|revert)(?:\(([a-z0-9]+(?:-[a-z0-9]+)*)\))?(!)?: (.+)$/u.exec(
      subject,
    );
  const breakingLine = body
    .split(/\r?\n/)
    .find(line => /^BREAKING[- ]CHANGE:\s*/.test(line))
    ?.replace(/^BREAKING[- ]CHANGE:\s*/, '')
    .trim();

  if (!headerMatch) {
    return {
      sha: commit.sha,
      shortSha: commit.sha.slice(0, 7),
      type: 'other',
      scope: '',
      breaking: Boolean(breakingLine),
      breakingNote: breakingLine ?? '',
      summary: subject,
    };
  }

  const [, type, scope = '', bang = '', summary] = headerMatch;
  if (type === 'chore' && scope === 'release') {
    return null;
  }

  return {
    sha: commit.sha,
    shortSha: commit.sha.slice(0, 7),
    type,
    scope,
    breaking: Boolean(bang || breakingLine),
    breakingNote: breakingLine ?? '',
    summary: summary.trim(),
  };
}

export function categorizeCommits(commits, { includeInternal = false } = {}) {
  const sections = {
    breaking: [],
    feat: [],
    fix: [],
    improve: [],
    other: [],
  };

  for (const raw of commits) {
    const parsed = parseConventionalCommit(raw);
    if (!parsed) continue;
    if (parsed.breaking) {
      sections.breaking.push(parsed);
      continue;
    }
    if (parsed.type === 'feat') {
      sections.feat.push(parsed);
    } else if (parsed.type === 'fix' || parsed.type === 'revert') {
      sections.fix.push(parsed);
    } else if (parsed.type === 'perf' || parsed.type === 'refactor') {
      sections.improve.push(parsed);
    } else if (includeInternal && !['test', 'ci', 'docs'].includes(parsed.type)) {
      sections.other.push(parsed);
    }
  }

  return sections;
}

function countCategorized(sections) {
  return (
    sections.breaking.length +
    sections.feat.length +
    sections.fix.length +
    sections.improve.length +
    sections.other.length
  );
}

function formatCommitBullet(entry, repo) {
  const scopeText = entry.scope ? `**${SCOPE_LABELS[entry.scope] ?? entry.scope}**：` : '';
  const breakingSuffix = entry.breakingNote ? `（${entry.breakingNote}）` : '';
  const commitLink = entry.sha
    ? `[\`${entry.shortSha}\`](https://github.com/${repo}/commit/${entry.sha})`
    : `\`${entry.shortSha}\``;
  return `- ${scopeText}${entry.summary}${breakingSuffix}（${commitLink}）`;
}

function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '').trim();
}

function buildInstallSection(parsedTag, { repo, apiOrigin, signed }) {
  const downloadBase = `https://github.com/${repo}/releases/download/${parsedTag.tag}`;
  if (parsedTag.track === 'flutter-macos') {
    const modeNote =
      signed === false
        ? `未签名测试包（\`DontsKb-Flutter-${parsedTag.version}-macos-unsigned.dmg\` / \`.zip\`），仅用于本地验证。`
        : `含 Apple 签名公证安装包 \`DontsKb-Flutter-${parsedTag.version}-macos.dmg\` 与应用归档 \`.zip\`，已安装用户可在应用内通过 Sparkle 检查更新。`;
    return [
      `- **适用环境**：macOS 14.4 及以上，默认连接 \`${apiOrigin}\`。`,
      `- **安装与更新**：${modeNote}`,
      `- **完整性校验**：下载区提供 \`SHA256SUMS\`（\`shasum -a 256 -c SHA256SUMS\`）。`,
    ].join('\n');
  }
  if (parsedTag.track === 'android') {
    return [
      `- **适用环境**：Android arm64（\`DontsKb_${parsedTag.version}_arm64.apk\`），默认连接 \`${apiOrigin}\`。`,
      `- **安装与更新**：下载 APK 直接安装；后续使用相同签名覆盖升级，也可在应用内检查更新。`,
      `- **完整性校验**：下载区提供 \`manifest.json\` 与 \`SHA256SUMS\`。`,
    ].join('\n');
  }
  if (parsedTag.track === 'cli') {
    return [
      `- **安装 / 升级**：下载 [install.sh](${downloadBase}/install.sh) 执行 \`DONTKSB_VERSION=${parsedTag.tag} sh install.sh\`；已通过脚本安装的用户可直接运行 \`dontskb update\`。`,
      `- **提供产物**：macOS 与 Linux 的 ARM64 / x64 独立压缩包及 [SHA256SUMS](${downloadBase}/SHA256SUMS)。`,
      `- **使用文档**：[CLI 使用指南](https://github.com/${repo}/blob/${parsedTag.tag}/docs/cli.md)。`,
    ].join('\n');
  }
  return [
    `- **提供产物**：\`dontskb-browser-extension-v${parsedTag.version}.zip\` 与对应 \`.sha256\` 校验文件。`,
    `- **安装 / 升级**：解压后在 Chromium 扩展页开启开发者模式加载或替换原有目录。`,
  ].join('\n');
}

export function renderReleaseNotes({
  parsedTag,
  prevTag,
  targetSha,
  filteredCommits,
  allCommits = [],
  highlights = '',
  repo = DEFAULT_REPO,
  apiOrigin = DEFAULT_API_ORIGIN,
  signed = true,
}) {
  const blocks = [];
  const cleanedHighlights = stripHtmlComments(highlights);
  if (cleanedHighlights) {
    blocks.push(/^#{1,3}\s+/m.test(cleanedHighlights) ? cleanedHighlights : `## 本次亮点\n\n${cleanedHighlights}`);
  }

  let sections = categorizeCommits(filteredCommits, { includeInternal: false });
  if (countCategorized(sections) === 0) {
    sections = categorizeCommits(filteredCommits, { includeInternal: true });
  }
  if (countCategorized(sections) === 0 && allCommits.length > 0) {
    sections = categorizeCommits(allCommits, { includeInternal: false });
  }

  const changeParts = [];
  const groups = [
    ['### ⚠️ 破坏性变更', sections.breaking],
    ['### ✨ 新增功能', sections.feat],
    ['### 🐛 问题修复', sections.fix],
    ['### ⚡ 优化改进', sections.improve],
    ['### 📦 构建与维护', sections.other],
  ];
  for (const [heading, items] of groups) {
    if (items.length === 0) continue;
    changeParts.push(`${heading}\n\n${items.map(entry => formatCommitBullet(entry, repo)).join('\n')}`);
  }

  if (changeParts.length > 0) {
    blocks.push(`## 变更内容\n\n${changeParts.join('\n\n')}`);
  } else {
    blocks.push('## 变更内容\n\n- 本次为版本同步或打包维护发布，无新增功能变更。');
  }

  blocks.push(`## 安装与产物\n\n${buildInstallSection(parsedTag, { repo, apiOrigin, signed })}`);

  const metaLines = [];
  if (targetSha) {
    metaLines.push(`- **构建提交**：[\`${targetSha.slice(0, 8)}\`](https://github.com/${repo}/commit/${targetSha})`);
  }
  if (prevTag) {
    metaLines.push(
      `- **完整变更**：[${prevTag}...${parsedTag.tag}](https://github.com/${repo}/compare/${prevTag}...${parsedTag.tag})`,
    );
  }
  metaLines.push(`- **其他端下载**：[全部 Releases](https://github.com/${repo}/releases)`);
  blocks.push(`## 校验与记录\n\n${metaLines.join('\n')}`);

  return `${blocks.join('\n\n')}\n`;
}

function runGit(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd();
}

function readGitCommits(cwd, range, paths = []) {
  const args = ['log', '--no-merges', '--format=%H%x1f%s%x1f%b%x1e', range];
  if (paths.length > 0) {
    args.push('--', ...paths);
  }
  const output = runGit(cwd, args);
  if (!output) return [];
  return output
    .split('\x1e')
    .map(chunk => chunk.trim())
    .filter(Boolean)
    .map(chunk => {
      const [sha = '', subject = '', body = ''] = chunk.split('\x1f');
      return { sha: sha.trim(), subject: subject.trim(), body: body.trim() };
    })
    .filter(item => item.sha.length > 0);
}

export function generateReleaseNotesFromRepo({
  cwd,
  tag,
  ref = 'HEAD',
  prevTag = '',
  highlightsFile = '',
  repo = DEFAULT_REPO,
  apiOrigin = DEFAULT_API_ORIGIN,
  signed = true,
}) {
  const parsedTag = parseReleaseTag(tag);
  const targetRef = ref || 'HEAD';
  const targetSha = runGit(cwd, ['rev-parse', `${targetRef}^{commit}`]);

  let resolvedPrevTag = prevTag || null;
  if (!resolvedPrevTag) {
    const mergedTags = runGit(cwd, ['tag', '--merged', targetSha])
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);
    const tagShas = new Map();
    for (const candidate of mergedTags) {
      if (RELEASE_TRACKS[parsedTag.track].stablePattern.test(candidate)) {
        tagShas.set(candidate, runGit(cwd, ['rev-parse', `${candidate}^{commit}`]));
      }
    }
    resolvedPrevTag = findPreviousTag(parsedTag, mergedTags, { targetSha, tagShas });
  }

  const range = resolvedPrevTag ? `${resolvedPrevTag}..${targetSha}` : targetSha;
  const trackPaths = RELEASE_TRACKS[parsedTag.track].paths;
  const filteredCommits = readGitCommits(cwd, range, trackPaths);
  const allCommits = filteredCommits.length === 0 ? readGitCommits(cwd, range) : [];

  const candidateHighlightsPath = highlightsFile
    ? path.resolve(cwd, highlightsFile)
    : path.join(cwd, 'docs/releases', `${parsedTag.tag}.md`);
  const highlights = existsSync(candidateHighlightsPath) ? readFileSync(candidateHighlightsPath, 'utf8') : '';

  const markdown = renderReleaseNotes({
    parsedTag,
    prevTag: resolvedPrevTag,
    targetSha,
    filteredCommits,
    allCommits,
    highlights,
    repo,
    apiOrigin,
    signed,
  });

  return {
    parsedTag,
    prevTag: resolvedPrevTag,
    targetSha,
    highlightsPath: candidateHighlightsPath,
    filteredCommits,
    markdown,
  };
}

function buildHighlightsTemplate(result) {
  const sections = categorizeCommits(result.filteredCommits, { includeInternal: false });
  const hints = [...sections.breaking, ...sections.feat, ...sections.fix, ...sections.improve]
    .map(item => `<!-- - ${item.summary} (${item.shortSha}) -->`)
    .join('\n');
  return [
    `<!-- ${result.parsedTag.tag} 手写亮点（发版时会自动置顶在 Release 正文最上方；若不需要可删除本文件） -->`,
    hints || '<!-- 暂无匹配提交，可在此补充本次亮点与升级提示 -->',
    '',
    '## 本次亮点',
    '',
    '- 在此补充 1～3 条面向用户的核心变化。',
    '',
  ].join('\n');
}

function parseCliArgs(argv) {
  const options = {
    tag: '',
    ref: 'HEAD',
    prevTag: '',
    output: '',
    highlights: '',
    repo: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
    apiOrigin: process.env.DONTSKB_DESKTOP_API_ORIGIN || process.env.DONTSKB_MOBILE_API_ORIGIN || DEFAULT_API_ORIGIN,
    signed: true,
    write: false,
    force: false,
    cwd: process.cwd(),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '--tag') options.tag = next();
    else if (arg === '--ref') options.ref = next();
    else if (arg === '--prev-tag') options.prevTag = next();
    else if (arg === '--output' || arg === '-o') options.output = next();
    else if (arg === '--highlights') options.highlights = next();
    else if (arg === '--repo') options.repo = next();
    else if (arg === '--api-origin') options.apiOrigin = next();
    else if (arg === '--unsigned') options.signed = false;
    else if (arg === '--signed') options.signed = next() !== 'false';
    else if (arg === '--write') options.write = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--cwd') options.cwd = next();
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/generate-release-notes.mjs --tag <tag> [options]

Options:
  --tag <tag>           Release tag (flutter-macos-vX.Y.Z | android-vX.Y.Z | vX.Y.Z | browser-extension-vX.Y.Z)
  --ref <git-ref>       Target commit or tag (default: HEAD)
  --prev-tag <tag>      Override previous tag on the same release track
  --output, -o <path>   Write rendered Markdown to file instead of stdout
  --highlights <path>   Override optional highlights Markdown file (default: docs/releases/<tag>.md)
  --repo <owner/name>   GitHub repository (default: GITHUB_REPOSITORY or ${DEFAULT_REPO})
  --api-origin <url>    Client API origin shown in install notes
  --unsigned            Mark macOS release notes as unsigned test build
  --write               Create a starter highlights draft at docs/releases/<tag>.md
  --force               Overwrite existing highlights draft when using --write`);
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!options.tag) {
    throw new Error('Missing required option: --tag <tag>');
  }
  return options;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    const result = generateReleaseNotesFromRepo({
      cwd: options.cwd,
      tag: options.tag,
      ref: options.ref,
      prevTag: options.prevTag,
      highlightsFile: options.highlights,
      repo: options.repo,
      apiOrigin: options.apiOrigin,
      signed: options.signed,
    });

    if (options.write) {
      if (existsSync(result.highlightsPath) && !options.force) {
        throw new Error(`Highlights file already exists: ${result.highlightsPath} (pass --force to overwrite)`);
      }
      mkdirSync(path.dirname(result.highlightsPath), { recursive: true });
      writeFileSync(result.highlightsPath, buildHighlightsTemplate(result), 'utf8');
      console.log(`Created highlights draft: ${path.relative(options.cwd, result.highlightsPath)}`);
    } else if (options.output) {
      const target = path.resolve(options.cwd, options.output);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, result.markdown, 'utf8');
    } else {
      process.stdout.write(result.markdown);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
