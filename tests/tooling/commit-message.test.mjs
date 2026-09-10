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

test('accepts conventional commit headers with a Chinese summary', async (t) => {
  for (const message of [
    'feat(agent): 优化提案错误反馈\n',
    'fix: 修复文章切换时的闪烁\n',
    'feat(api)!: 调整文档变更请求结构\n\nBREAKING CHANGE: 客户端必须提交 edits 对象。\n',
  ]) {
    assert.equal((await validate(t, message)).ok, true, message);
  }
});

test('allows Git generated and autosquash commit headers', async (t) => {
  for (const message of [
    "Merge branch 'main' into codex/agent-tools\n",
    'Revert "feat(agent): 优化提案错误反馈"\n',
    'fixup! feat(agent): 优化提案错误反馈\n',
    'squash! docs(repo): 补充提交规范\n',
  ]) {
    assert.equal((await validate(t, message)).ok, true, message);
  }
});

test('rejects unsupported types, malformed scopes and non-Chinese summaries', async (t) => {
  for (const message of [
    'feature(agent): 增加提案预览\n',
    'feat(Agent): 增加提案预览\n',
    'feat(agent) 增加提案预览\n',
    'feat(agent): improve proposal preview\n',
  ]) {
    const result = await validate(t, message);
    assert.equal(result.ok, false, message);
    assert.match(result.error, /提交信息格式不正确/);
  }
});

test('rejects empty, punctuated and overly long summaries', async (t) => {
  for (const message of [
    'feat(agent): \n',
    'feat(agent): 优化提案错误反馈。\n',
    `feat(agent): ${'优化'.repeat(40)}\n`,
  ]) {
    const result = await validate(t, message);
    assert.equal(result.ok, false, message);
    assert.match(result.error, /提交信息格式不正确/);
  }
});
