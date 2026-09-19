/** Freeze user edits while a close transaction awaits draft persistence/checkpoints. */
export async function freezeDesktopEditing(): Promise<() => void> {
  const root = document.getElementById('root');
  const wasInert = root?.inert ?? false;
  const previous = document.activeElement;
  const events = ['beforeinput', 'keydown', 'paste', 'cut', 'drop', 'click', 'pointerdown'] as const;
  const block = (event: Event) => {
    // Confirmation dialogs are mounted outside the application root.
    if (event.target instanceof Element && event.target.closest('.brand-confirm')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const event of events) document.addEventListener(event, block, true);
  if (root) root.inert = true;
  if (previous instanceof HTMLElement) previous.blur();
  // Let blur/composition-end and React's pending input updates settle first.
  await new Promise<void>(resolve => {
    let frame = 0;
    const finish = () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      resolve();
    };
    // Hidden/minimized WebViews can suspend animation frames. Never gate exit on visibility.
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
