import { spawn } from 'node:child_process';

/** Best-effort browser opener; failure is non-fatal because the URL is always printed. */
export function openBrowser(url: string, launch: typeof spawn = spawn): Promise<boolean> {
  const command =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  const [file, ...args] = command;
  if (!file) return Promise.resolve(false);
  try {
    const child = launch(file, args, { stdio: 'ignore', detached: true, shell: false });
    return new Promise(resolve => {
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
      child.once('error', () => resolve(false));
    });
  } catch {
    return Promise.resolve(false);
  }
}
