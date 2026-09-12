import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const validator = path.join(root, 'scripts/validate-commit-message.mjs');

async function validate(t, message) {
  const directory = await mkdtemp(path.join(tmpdir(), 'dontskb-commit-message-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const messageFile = path.join(directory, 'COMMIT_EDITMSG');
  await writeFile(messageFile, message);
  try {
    execFileSync(process.execPath, [validator, messageFile], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, error: '' };
  } catch (error) {
    return { ok: false, error: String(error.stderr || error.stdout || error.message) };
  }
}

test('validates commit message headers against the repository commit rules', async t => {
  for (const { message, accepted } of [
    // Conventional commits with a Chinese summary.
    { message: 'feat(agent): 优化提案错误反馈\n', accepted: true },
    { message: 'fix: 修复文章切换时的闪烁\n', accepted: true },
    { message: 'feat(api)!: 调整文档变更请求结构\n\nBREAKING CHANGE: 客户端必须提交 edits 对象。\n', accepted: true },
    // Git generated and autosquash headers.
    { message: "Merge branch 'main' into codex/agent-tools\n", accepted: true },
    { message: 'Revert "feat(agent): 优化提案错误反馈"\n', accepted: true },
    { message: 'fixup! feat(agent): 优化提案错误反馈\n', accepted: true },
    { message: 'squash! docs(repo): 补充提交规范\n', accepted: true },
    // Unsupported types, malformed scopes and non-Chinese summaries.
    { message: 'feature(agent): 增加提案预览\n', accepted: false },
    { message: 'feat(Agent): 增加提案预览\n', accepted: false },
    { message: 'feat(agent) 增加提案预览\n', accepted: false },
    { message: 'feat(agent): improve proposal preview\n', accepted: false },
    // Empty, punctuated and overly long summaries.
    { message: 'feat(agent): \n', accepted: false },
    { message: 'feat(agent): 优化提案错误反馈。\n', accepted: false },
    { message: `feat(agent): ${'优化'.repeat(40)}\n`, accepted: false },
  ]) {
    const result = await validate(t, message);
    assert.equal(result.ok, accepted, message);
    if (!accepted) assert.match(result.error, /提交信息格式不正确/);
  }
});
