import { lstat, mkdir, readdir, readFile, readlink, symlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { CliError } from './errors.js';
import { cliInstallation } from './installation.js';

export async function bundledSkills() {
  const { bundle, store } = await cliInstallation();
  const source = join(bundle, 'skills');
  const links = store ? join(store, 'current', 'skills') : source;
  const entries = await readdir(source, { withFileTypes: true });
  const skills = [];
  for (const entry of entries.filter(item => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(source, entry.name, 'SKILL.md');
    const content = await readFile(path, 'utf8');
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
    const metadata = header && parse(header[1]!);
    if (
      !metadata ||
      metadata.name !== entry.name ||
      typeof metadata.description !== 'string' ||
      !metadata.description.trim()
    )
      throw new CliError('local_io', `随包 Skill 的名称或说明无效：${entry.name}`);
    skills.push({
      name: entry.name,
      description: metadata.description as string,
      path,
      source: join(links, entry.name),
      content,
    });
  }
  if (!skills.length) throw new CliError('local_io', '随包 Skills 目录为空。');
  return skills;
}

function targetDirectory(agent?: string, dir?: string) {
  if (!!agent === !!dir)
    throw new CliError('usage', '选择 --agent codex、claude、pi 之一，或用 --dir 指定 Skills 目录。');
  if (dir) return resolve(dir);
  switch (agent) {
    case 'pi':
    case 'codex':
      return join(homedir(), '.agents', 'skills');
    case 'claude':
      return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills');
    default:
      throw new CliError('usage', '--agent 可选 codex、claude 或 pi。');
  }
}

async function alreadyLinked(path: string, source: string) {
  try {
    const stat = await lstat(path);
    if (stat.isSymbolicLink() && resolve(dirname(path), await readlink(path)) === source) return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  throw new CliError('conflict', `Skills 目录已有同名内容：${path}`, {
    nextAction: '核对已有目录的内容，再选择安装位置。',
  });
}

export async function installSkills(agent?: string, dir?: string) {
  const directory = targetDirectory(agent, dir);
  const skills = await bundledSkills();
  await mkdir(directory, { recursive: true });
  const pending = [];
  for (const skill of skills) {
    const path = join(directory, skill.name);
    if (!(await alreadyLinked(path, skill.source))) pending.push({ path, source: skill.source });
  }
  const installed = [];
  for (const item of pending) {
    try {
      await symlink(item.source, item.path, 'dir');
      installed.push(basename(item.path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST' && (await alreadyLinked(item.path, item.source))) continue;
      throw new CliError('local_io', `无法启用 Skill：${item.path}`, {
        nextAction: '核对目录写入权限后重试，已启用的 Skill 会被跳过。',
      });
    }
  }
  return { directory, installed, available: skills.map(skill => skill.name) };
}
