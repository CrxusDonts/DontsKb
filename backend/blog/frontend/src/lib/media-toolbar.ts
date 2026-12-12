import { createFigureIcon } from './figure-icon';

export const minZoom = 0.5;
export const maxZoom = 8;

type ViewerActions = {
  scaleBy: (factor: number) => void;
  fit: () => void;
  close: () => void;
};

function control(label: string, shortcut: string, icon: string, run: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = `${label}（${shortcut}）`;
  button.append(createFigureIcon(icon));
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') !== 'true') run();
  });
  return button;
}

export function mountMediaToolbar(dialog: HTMLDialogElement, title: string, actions: ViewerActions) {
  const toolbar = document.createElement('div');
  toolbar.className = 'media-toolbar';
  const heading = document.createElement('h2');
  heading.id = 'media-dialog-title';
  heading.textContent = title;
  heading.title = title;
  dialog.setAttribute('aria-labelledby', heading.id);

  const controls = document.createElement('div');
  controls.className = 'media-controls';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', '缩放');
  const minus = control('缩小', '−', 'M5 12h14', () => actions.scaleBy(1 / 1.5));
  const plus = control('放大', '+', 'M5 12h14M12 5v14', () => actions.scaleBy(1.5));
  const fit = control(
    '适应窗口',
    '0',
    'M8 4H5a1 1 0 0 0-1 1v3M16 4h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3M20 16v3a1 1 0 0 1-1 1h-3M8 9h8v6H8z',
    actions.fit,
  );
  fit.className = 'media-fit';
  const percentage = document.createElement('span');
  percentage.id = 'media-zoom-level';
  fit.setAttribute('aria-describedby', percentage.id);
  fit.append(percentage);
  controls.append(minus, fit, plus);
  const close = control('关闭大图', 'Esc', 'M6 6l12 12M18 6 6 18', actions.close);
  close.className = 'media-close';
  toolbar.append(heading, controls, close);
  dialog.append(toolbar);

  dialog.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.key === '+' || event.key === '=') plus.click();
    else if (event.key === '-') minus.click();
    else if (event.key === '0') fit.click();
    else return;
    event.preventDefault();
  });

  return (zoom: number) => {
    const value = Math.round(zoom * 100) + '%';
    if (percentage.textContent !== value) percentage.textContent = value;
    fit.classList.toggle('is-adjusted', value !== '100%');
    // 保留键盘焦点，达到上限后仍可直接反向缩放。
    minus.setAttribute('aria-disabled', String(zoom <= minZoom));
    plus.setAttribute('aria-disabled', String(zoom >= maxZoom));
  };
}
