/** Freeze user edits while a close transaction awaits draft persistence/checkpoints. */
export async function freezeDesktopEditing(): Promise<() => void> {
  const root = document.getElementById('root');
  const wasInert = root?.inert ?? false;
  const previous = document.activeElement;
  const events = ['beforeinput', 'keydown', 'paste', 'cut', 'drop', 'click', 'pointerdown'] as const;
  const block = (event: Event) => {
    // 确认对话框挂在应用根节点之外。
    if (event.target instanceof Element && event.target.closest('.brand-confirm')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const event of events) document.addEventListener(event, block, true);
  if (root) root.inert = true;
  if (previous instanceof HTMLElement) previous.blur();
  // 先让失焦、输入法结束事件和 React 尚未处理的输入更新完成。
  await new Promise<void>(resolve => {
    let frame = 0;
    const finish = () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      resolve();
    };
    // 隐藏或最小化的 WebView 可能暂停动画帧，退出流程不能依赖页面可见。
    const timeout = setTimeout(finish, 100);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(finish);
    });
  });
  return () => {
    for (const event of events) document.removeEventListener(event, block, true);
    if (root) root.inert = wasInert;
    if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
  };
}
