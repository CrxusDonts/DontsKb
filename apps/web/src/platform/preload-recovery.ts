export function installPreloadRecovery(deps: { requestReload: () => Promise<void> }): () => void {
  let notice: HTMLElement | undefined;
  const onError = () => {
    if (notice) return;
    notice = document.createElement('div');
    notice.id = 'desktop-resource-update';
    notice.className = 'desktop-status';
    notice.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.textContent = '界面资源已更新，重新加载后继续。';
    const button = document.createElement('button');
    button.type = 'button';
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
