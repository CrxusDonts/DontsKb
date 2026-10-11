import { isTauri } from '@tauri-apps/api/core';
export async function bootstrapPlatform(): Promise<(() => Promise<void>) | undefined> {
  if (!isTauri()) return undefined;
  const { initializeDesktop } = await import('./desktop');
  return initializeDesktop();
}
