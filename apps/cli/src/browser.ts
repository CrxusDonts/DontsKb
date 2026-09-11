import { spawn } from 'node:child_process';

/** Best-effort browser opener; failure is non-fatal because the URL is always printed. */
export function openBrowser(url: string): boolean {
  const command =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  const [file, ...args] = command;
  if (!file) return false;
  try {
    const child = spawn(file, args, { stdio: 'ignore', detached: true, shell: false });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
