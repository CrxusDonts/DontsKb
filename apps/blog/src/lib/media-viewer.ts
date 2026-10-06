let viewer: HTMLDialogElement | undefined;
let activeImage: HTMLImageElement | undefined;
let updateImage: (() => void) | undefined;
let disposeViewer: (() => void) | undefined;
const duration = 300;
const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';

// Resource replacement and page departure cannot wait for a visual exit.
export function closeMediaViewer() {
  disposeViewer?.();
}
export function refreshMediaViewer(image: HTMLImageElement) {
  if (activeImage === image) updateImage?.();
}

function transformBetween(from: DOMRect, to: DOMRect) {
  return `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width}, ${from.height / to.height})`;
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
    const origin = image.getBoundingClientRect();
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const dialog = document.createElement('dialog');
    dialog.className = 'media-dialog';
    dialog.dataset.mediaState = 'opening';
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
    let disposed = false;
    let closing = false;
    let opened = false;
    let animation: Animation | undefined;
    let flight: HTMLDivElement | undefined;
    const cancelMotion = () => {
      const previous = animation;
      animation = undefined;
      previous?.cancel();
      flight?.remove();
      flight = undefined;
      large.style.opacity = '';
    };
    const finishOpening = () => {
      if (disposed || closing) return;
      cancelMotion();
      dialog.dataset.mediaState = 'open';
    };
    const fit = () => {
      const naturalWidth = large.naturalWidth || image.naturalWidth || 1;
      const naturalHeight = large.naturalHeight || image.naturalHeight || 1;
      const scale = Math.max(
        0,
        Math.min((stage.clientWidth - 32) / naturalWidth, (stage.clientHeight - 32) / naturalHeight, 1),
      );
      large.style.width = `${Math.max(1, naturalWidth * scale * zoom)}px`;
      large.style.height = 'auto';
    };
    const runMotion = (element: HTMLElement, frames: Keyframe[], complete: () => void) => {
      if (preference.matches || typeof element.animate !== 'function') {
        complete();
        return;
      }
      const current = element.animate(frames, { duration, easing, fill: 'both' });
      animation = current;
      void current.finished.then(
        () => {
          if (!disposed && animation === current) complete();
        },
        () => {
          // Superseded animations never finish another interaction.
        },
      );
    };
    const makeFlight = (rect: DOMRect) => {
      flight = document.createElement('div');
      flight.className = 'media-flight';
      flight.setAttribute('aria-hidden', 'true');
      // The dialog has no transform; fixed coordinates remain viewport-relative.
      flight.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;transform-origin:center;`;
      flight.style.backgroundImage = `url(${JSON.stringify(large.currentSrc || large.src)})`;
      dialog.append(flight);
      large.style.opacity = '0';
      return flight;
    };
    const openImage = () => {
      if (disposed || closing || opened || !large.naturalWidth) return;
      opened = true;
      fit();
      const target = large.getBoundingClientRect();
      if (preference.matches || origin.width <= 0 || origin.height <= 0 || target.width <= 0 || target.height <= 0) {
        finishOpening();
        return;
      }
      runMotion(
        makeFlight(target),
        [
          { transform: transformBetween(origin, target), opacity: 0.4 },
          { transform: 'none', opacity: 1 },
        ],
        finishOpening,
      );
    };
    const resizeImage = () => {
      if (disposed || closing) return;
      finishOpening();
      fit();
    };
    const zoomImage = (value: number, resetScroll = false) => {
      if (disposed || closing) return;
      const previous = (flight ?? large).getBoundingClientRect();
      opened = true;
      finishOpening();
      zoom = value;
      fit();
      if (resetScroll) stage.scrollTo(0, 0);
      const target = large.getBoundingClientRect();
      if (!large.naturalWidth || previous.width <= 0 || previous.height <= 0 || target.width <= 0 || target.height <= 0)
        return;
      runMotion(large, [{ transform: transformBetween(previous, target) }, { transform: 'none' }], cancelMotion);
    };
    const action = (name: string, run: () => void) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = name;
      control.addEventListener('click', run);
      controls.append(control);
      return control;
    };
    action('缩小', () => zoomImage(Math.max(0.5, zoom / 1.5)));
    action('放大', () => zoomImage(Math.min(8, zoom * 1.5)));
    action('适应窗口', () => zoomImage(1, true));
    const requestClose = () => {
      if (disposed || closing) return;
      const previous = (flight ?? large).getBoundingClientRect();
      cancelMotion();
      closing = true;
      dialog.dataset.mediaState = 'closing';
      const target = image.getBoundingClientRect();
      if (
        image.isConnected &&
        large.naturalWidth &&
        previous.width > 0 &&
        previous.height > 0 &&
        target.width > 0 &&
        target.height > 0
      ) {
        runMotion(
          makeFlight(previous),
          [
            { transform: 'none', opacity: 1 },
            { transform: transformBetween(target, previous), opacity: 0.4 },
          ],
          dispose,
        );
      } else {
        runMotion(dialog, [{ opacity: 1 }, { opacity: 0 }], dispose);
      }
    };
    const close = action('关闭', requestClose);
    close.setAttribute('aria-label', '关闭大图');
    toolbar.append(heading, controls);
    dialog.append(toolbar, stage);
    document.body.append(dialog);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    viewer = dialog;
    activeImage = image;
    updateImage = () => {
      if (disposed || closing) return;
      opened = true;
      finishOpening();
      large.src = image.src;
      if (large.complete) fit();
    };
    const load = () => {
      if (disposed || closing) return;
      if (!opened) openImage();
      else if (dialog.dataset.mediaState !== 'opening') resizeImage();
    };
    large.addEventListener('load', load);
    large.src = image.src;
    dialog.showModal();
    fit();
    close.focus();
    let stageWidth = stage.clientWidth;
    let stageHeight = stage.clientHeight;
    const resize = new ResizeObserver(() => {
      if (stageWidth === stage.clientWidth && stageHeight === stage.clientHeight) return;
      stageWidth = stage.clientWidth;
      stageHeight = stage.clientHeight;
      resizeImage();
    });
    resize.observe(stage);
    dialog.addEventListener('click', event => {
      if (event.target === dialog) requestClose();
    });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      requestClose();
    });
    const reduce = () => {
      if (!preference.matches || disposed) return;
      if (closing) dispose();
      else finishOpening();
    };
    const depart = () => dispose();
    preference.addEventListener('change', reduce);
    window.addEventListener('pagehide', depart);
    function dispose() {
      if (disposed) return;
      disposed = true;
      cancelMotion();
      resize.disconnect();
      large.removeEventListener('load', load);
      preference.removeEventListener('change', reduce);
      window.removeEventListener('pagehide', depart);
      if (dialog.open) dialog.close();
      dialog.remove();
      if (viewer === dialog) {
        document.body.style.overflow = previousOverflow;
        viewer = undefined;
        activeImage = undefined;
        updateImage = undefined;
        disposeViewer = undefined;
        if (button.isConnected) button.focus({ preventScroll: true });
      }
    }
    disposeViewer = dispose;
    dialog.addEventListener('close', dispose, { once: true });
    if (large.complete) openImage();
    if (preference.matches) finishOpening();
  });
}
