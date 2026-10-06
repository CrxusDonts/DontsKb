let viewer: HTMLDialogElement | undefined;
let activeImage: HTMLImageElement | undefined;
let updateImage: (() => void) | undefined;
let disposeViewer: (() => void) | undefined;

export function closeMediaViewer() {
  viewer?.close();
  disposeViewer?.();
}
export function refreshMediaViewer(image: HTMLImageElement) {
  if (activeImage === image) updateImage?.();
}

export function makeZoomable(image: HTMLImageElement, label = '放大图片') {
  if (image.parentElement?.classList.contains('media-open')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'media-open';
  button.setAttribute('aria-label', image.alt ? `${label}：${image.alt}` : label);
  image.before(button);
  button.append(image);
  button.addEventListener('click', () => {
    closeMediaViewer();
    const dialog = document.createElement('dialog');
    dialog.className = 'media-dialog';
    const heading = document.createElement('h2');
    heading.id = 'media-dialog-title';
    heading.textContent = image.alt || '图片';
    dialog.setAttribute('aria-labelledby', heading.id);
    const toolbar = document.createElement('div');
    toolbar.className = 'media-toolbar';
    const controls = document.createElement('div');
    controls.className = 'media-controls';
    const stage = document.createElement('div');
    stage.className = 'media-stage';
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', '大图阅读区域，可滚动查看');
    const canvas = document.createElement('div');
    canvas.className = 'media-canvas';
    const large = document.createElement('img');
    large.alt = image.alt;
    canvas.append(large);
    stage.append(canvas);
    let zoom = 1;
    const fit = () => {
      const scale = Math.min(
        (stage.clientWidth - 32) / (large.naturalWidth || 1),
        (stage.clientHeight - 32) / (large.naturalHeight || 1),
        1,
      );
      large.style.width = `${Math.max(1, large.naturalWidth * scale * zoom)}px`;
      large.style.height = 'auto';
    };
    const action = (name: string, run: () => void) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = name;
      control.addEventListener('click', run);
      controls.append(control);
      return control;
    };
    action('缩小', () => {
      zoom = Math.max(0.5, zoom / 1.5);
      fit();
    });
    action('放大', () => {
      zoom = Math.min(8, zoom * 1.5);
      fit();
    });
    action('适应窗口', () => {
      zoom = 1;
      fit();
      stage.scrollTo(0, 0);
    });
    const close = action('关闭', () => dialog.close());
    close.setAttribute('aria-label', '关闭大图');
    toolbar.append(heading, controls);
    dialog.append(toolbar, stage);
    document.body.append(dialog);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    viewer = dialog;
    activeImage = image;
    updateImage = () => {
      large.src = image.src;
    };
    large.addEventListener('load', fit);
    updateImage();
    dialog.showModal();
    fit();
    close.focus();
    const resize = new ResizeObserver(fit);
    resize.observe(stage);
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      resize.disconnect();
      dialog.remove();
      document.body.style.overflow = previousOverflow;
      viewer = undefined;
      activeImage = undefined;
      updateImage = undefined;
      disposeViewer = undefined;
      if (button.isConnected) button.focus({ preventScroll: true });
    };
    disposeViewer = dispose;
    dialog.addEventListener('close', dispose, { once: true });
  });
}
