import { readFileSync } from 'node:fs';

const messageFile = process.argv[2];
const fail = () => {
  console.error(`提交信息格式不正确。

请使用：<type>(<scope>): <中文摘要>
例如：feat(agent): 优化提案错误反馈

允许的 type：feat、fix、refactor、perf、docs、test、build、ci、chore、revert
scope 可省略，使用小写字母、数字和连字符；首行不超过 72 个字符，摘要不以句号或感叹号结尾。
完整规范：docs/commit-convention.md`);
  process.exit(1);
};

if (!messageFile) fail();

const firstLine = readFileSync(messageFile, 'utf8').split(/\r?\n/, 1)[0];
if (/^(?:Merge\b|Revert ")/.test(firstLine)) process.exit(0);

const header = firstLine.replace(/^(?:(?:fixup|squash)! )+/, '');
const match = /^(feat|fix|refactor|perf|docs|test|build|ci|chore|revert)(?:\([a-z0-9]+(?:-[a-z0-9]+)*\))?!?: (.+)$/u.exec(header);
const summary = match?.[2];

if (!summary
  || !/\p{Script=Han}/u.test(summary)
  || /[。.!！]$/u.test(summary)
  || Array.from(header).length > 72) fail();
