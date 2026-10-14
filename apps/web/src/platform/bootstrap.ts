import { isTauri } from '@tauri-apps/api/core';
import { isAndroidRuntime } from './mobile-bridge';
export async function bootstrapPlatform(): Promise<(() => Promise<void>) | undefined> {
  if (!isTauri()) return undefined;
  if (isAndroidRuntime()) {
    const { initializeMobile } = await import('./mobile');
    return initializeMobile();
  }
  const { initializeDesktop } = await import('./desktop');
  return initializeDesktop();
}
