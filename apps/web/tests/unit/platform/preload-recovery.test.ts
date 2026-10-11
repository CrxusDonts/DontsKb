// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { installPreloadRecovery } from '../../../src/platform/preload-recovery';
it('keeps the current editor until an explicit safe reload request and cleans its listener', async () => {
  document.body.innerHTML = '<main id="root"><textarea>unsaved</textarea></main>';
  const reload = vi.fn(async () => {});
  const remove = installPreloadRecovery({ requestReload: reload });
  window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
  window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
  expect(reload).not.toHaveBeenCalled();
  expect(document.querySelector('textarea')?.value).toBe('unsaved');
  expect(document.querySelectorAll('#desktop-resource-update')).toHaveLength(1);
  document.querySelector<HTMLButtonElement>('#desktop-resource-update button')!.click();
  await Promise.resolve();
  expect(reload).toHaveBeenCalledOnce();
  remove();
  expect(document.getElementById('desktop-resource-update')).toBeNull();
  window.dispatchEvent(new Event('vite:preloadError'));
  expect(document.getElementById('desktop-resource-update')).toBeNull();
});
