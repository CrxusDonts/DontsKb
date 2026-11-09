export function installPreloadRecovery(deps: { requestReload: () => Promise<void> }): () => void {
  let notice: HTMLElement | undefined;
  const onError = () => {
    if (notice) return;
    notice = document.createElement('div');
    notice.id = 'desktop-resource-update';
    notice.className =
      'desktop-status fixed right-6 bottom-6 z-1000 max-w-[min(440px,calc(100vw-48px))] rounded-xl border border-solid border-kb-line bg-kb-surface px-4 py-3 text-sm text-kb-fg shadow-kb-overlay bottom-[104px] flex items-center gap-3';
    notice.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.textContent = '界面资源已更新，重新加载后继续。';
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
      'min-h-11 cursor-pointer rounded-md border border-solid border-current bg-transparent px-3 py-1 text-inherit disabled:opacity-50';
    button.textContent = '保存并重新加载';
    button.onclick = () => {
      if (button.disabled) return;
      button.disabled = true;
      void deps
        .requestReload()
        .catch(() => {
          text.textContent = '暂时无法安全重新加载，请稍后重试。';
        })
        .finally(() => {
          button.disabled = false;
        });
    };
    notice.append(text, button);
    document.body.append(notice);
  };
  window.addEventListener('vite:preloadError', onError);
  return () => {
    window.removeEventListener('vite:preloadError', onError);
    notice?.remove();
  };
}
