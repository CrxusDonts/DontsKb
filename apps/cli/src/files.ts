import { chmod, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';

export async function ensureDir(dir: string, mode = 0o700): Promise<void> {
  await mkdir(dir, { recursive: true });
  await chmod(dir, mode);
}

/** 为用户选择的输出创建父目录，不修改已有目录的权限。 */
export async function ensureOutputDir(dir: string, mode = 0o700): Promise<void> {
  const created = await mkdir(dir, { recursive: true, mode });
  if (created !== undefined) await chmod(dir, mode);
}

/** 在同一目录写临时文件、同步磁盘后原子替换；结果文件使用指定权限。 */
export async function writeAtomic(file: string, data: string, mode = 0o600): Promise<void> {
  const dir = dirname(file);
  await ensureOutputDir(dir);
  const temp = join(dir, `.${randomBytes(8).toString('hex')}.tmp`);
  try {
    const handle = await open(temp, 'wx', mode);
    try {
      await handle.writeFile(data, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, file);
    await chmod(file, mode);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function writeJsonAtomic(file: string, value: unknown, mode = 0o600): Promise<void> {
  await writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`, mode);
}

/** Node 的 SyntaxError 可能包含文章或会话文件原文，不能直接交给调用方。 */
export function parseLocalJson<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('本地输入不是有效的 JSON，请检查格式。');
  }
}

export async function readJsonFile<T>(file: string): Promise<T | null> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  if (!raw.trim()) return null;
  return parseLocalJson<T>(raw);
}
