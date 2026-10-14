import { getPlatform } from './runtime';

export async function saveNativeFile(blob: Blob, name: string): Promise<boolean> {
  if (getPlatform().kind === 'mobile') {
    const { saveMobileFile } = await import('./mobile');
    return saveMobileFile(blob, name);
  }
  const { saveDesktopFile } = await import('./desktop');
  return saveDesktopFile(blob, name);
}
