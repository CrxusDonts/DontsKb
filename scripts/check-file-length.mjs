import { readdir, readFile } from 'node:fs/promises';
import { dirname, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_LINES = 600;

export const TARGET_SCOPES = [
  { dir: 'apps/web/src', extensions: ['.ts', '.tsx'] },
  { dir: 'apps/flutter_client/lib', extensions: ['.dart'] },
];

export const GENERATED_PATTERNS = [/\.g\.dart$/, /\.freezed\.dart$/, /\.gen\.[^/]+$/];

// 明确豁免清单（严格保持极简，仅允许纯单一职责声明表）：
// - apps/flutter_client/lib/ui/core/kb_tokens.dart: 单一职责 ThemeExtension 设计令牌声明表（颜色/字体/间距/阴影常量定义，无业务逻辑）
export const ALLOWLIST = new Set(['apps/flutter_client/lib/ui/core/kb_tokens.dart']);

function toPosix(pathValue) {
  return sep === '/' ? pathValue : pathValue.split(sep).join(posix.sep);
}

function isGeneratedFile(relativePath) {
  return GENERATED_PATTERNS.some(pattern => pattern.test(relativePath));
}

function countLines(content) {
  if (content.length === 0) return 0;
  const normalized = content.endsWith('\n') ? content.slice(0, -1) : content;
  return normalized.length === 0 ? 0 : normalized.split('\n').length;
}

async function collectFiles(root, dir, extensions, out) {
  const entries = await readdir(resolve(root, dir), { withFileTypes: true });
  for (const entry of entries) {
    const childRel = toPosix(relative(root, resolve(root, dir, entry.name)));
    if (entry.isDirectory()) {
      await collectFiles(root, childRel, extensions, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!extensions.some(ext => childRel.endsWith(ext))) continue;
    if (isGeneratedFile(childRel)) continue;
    out.push(childRel);
  }
}

export async function checkFileLengths(root, maxLines = MAX_LINES) {
  const files = [];
  for (const scope of TARGET_SCOPES) {
    await collectFiles(root, scope.dir, scope.extensions, files);
  }
  files.sort();
  const violations = [];
  let checkedCount = 0;
  let skippedAllowlistCount = 0;
  for (const file of files) {
    if (ALLOWLIST.has(file)) {
      skippedAllowlistCount++;
      continue;
    }
    checkedCount++;
    const content = await readFile(resolve(root, file), 'utf8');
    const lines = countLines(content);
    if (lines > maxLines) {
      violations.push({ file, lines });
    }
  }
  return { checkedCount, skippedAllowlistCount, violations };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { checkedCount, skippedAllowlistCount, violations } = await checkFileLengths(root);
  if (violations.length > 0) {
    console.error(`File-length guardrail failed (max ${MAX_LINES} lines):`);
    for (const item of violations) {
      console.error(`  ${item.file}: ${item.lines} lines (+${item.lines - MAX_LINES})`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      `Checked ${checkedCount} Web/Flutter source files (<= ${MAX_LINES} lines; ${skippedAllowlistCount} allowlisted); 0 violations.`,
    );
  }
}
