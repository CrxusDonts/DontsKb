import { createFigureIcon } from './figure-icon';
import { currentThemePreference, getRawHtmlWorkSrcdoc, syncInlineHtmlWorkTheme } from './html-work-fit';
import { connectMediaGestures } from './media-gestures';

let viewer: HTMLDialogElement | undefined;
let activeImage: HTMLImageElement | undefined;
let updateImage: (() => void) | undefined;
let disposeViewer: (() => void) | undefined;
const duration = 300;
const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';

// 资源被替换或页面离开时，不能等待退出动画结束。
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
  connectMediaViewer(button, image);
}

export function makeWorkZoomable(target: HTMLIFrameElement | HTMLElement) {
  const stageOrParent = target.parentElement;
  if (!stageOrParent) return;
  const figure = stageOrParent.classList.contains('html-work-stage')
    ? stageOrParent.parentElement
    : stageOrParent;
  if (!figure || figure.classList.contains('zoomable-html-work')) return;
  const label =
    target instanceof HTMLIFrameElement
      ? target.title
      : (target.dataset.htmlWorkTitle ?? target.getAttribute('aria-label') ?? '');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'html-work-zoom';
  button.title = '放大图表';
  button.append(createFigureIcon('M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5'));
  button.setAttribute('aria-label', label ? `放大图表：${label}` : '放大图表');
  button.setAttribute('aria-haspopup', 'dialog');
  figure.classList.add('zoomable-html-work');
  if (stageOrParent === figure) {
    target.before(button);
  } else {
    stageOrParent.before(button);
  }
  connectMediaViewer(button, target);
}

function connectMediaViewer(button: HTMLButtonElement, source: HTMLImageElement | HTMLIFrameElement | HTMLElement) {
  button.addEventListener('click', () => {
    closeMediaViewer();
    const origin = source.getBoundingClientRect();
    const isImage = source instanceof HTMLImageElement;
    const isIframe = source instanceof HTMLIFrameElement;
    const isInlineWork = !isImage && !isIframe;
    const embedded = isIframe || isInlineWork;
    const title = isIframe
      ? source.title
      : isImage
        ? source.alt
        : (source.dataset.htmlWorkTitle ?? source.getAttribute('aria-label') ?? '');
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const dialog = document.createElement('dialog');
    dialog.className = 'media-dialog';
    dialog.dataset.mediaState = 'opening';
    const heading = document.createElement('h2');
    heading.id = 'media-dialog-title';
    heading.textContent = title || (embedded ? '图表' : '图片');
    dialog.setAttribute('aria-labelledby', heading.id);
    const toolbar = document.createElement('div');
    toolbar.className = 'media-toolbar';
    const controls = document.createElement('div');
    controls.className = 'media-controls';
    const stage = document.createElement('div');
    stage.className = 'media-stage';
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', '大图阅读区域，可拖动和双指缩放');
    const canvas = document.createElement('div');
    canvas.className = 'media-canvas';
    const large = isIframe
      ? document.createElement('iframe')
      : isInlineWork
        ? document.createElement('div')
        : document.createElement('img');
    const image = large instanceof HTMLImageElement ? large : undefined;
    const work = large instanceof HTMLIFrameElement ? large : undefined;
    const inlineWork = isInlineWork ? large : undefined;
    const content = work || inlineWork ? document.createElement('div') : large;
    let inlineVector = false;
    if (isIframe && work) {
      content.className = 'media-html-work';
      work.title = title || '图表';
      work.tabIndex = -1;
      work.setAttribute('sandbox', 'allow-scripts');
      work.referrerPolicy = 'no-referrer';
      work.srcdoc = getRawHtmlWorkSrcdoc(source) ?? source.srcdoc;
      content.append(work);
    } else if (inlineWork) {
      content.className = 'media-html-work media-html-work-inline-wrap';
      inlineWork.className = 'html-work-inline';
      syncInlineHtmlWorkTheme(inlineWork, currentThemePreference());
      if (typeof inlineWork.attachShadow === 'function') {
        const shadow = inlineWork.attachShadow({ mode: 'open' });
        if (source.shadowRoot) {
          for (const node of source.shadowRoot.childNodes) {
            shadow.append(node.cloneNode(true));
          }
          inlineVector = Boolean(shadow.querySelector('svg[viewBox]'));
        } else {
          const tpl = source.querySelector<HTMLTemplateElement>(':scope > template[shadowrootmode="open"]');
          if (tpl) {
            shadow.append(tpl.content.cloneNode(true));
            inlineVector = Boolean(shadow.querySelector('svg[viewBox]'));
          }
        }
      }
      content.append(inlineWork);
    } else if (image) {
      image.alt = title;
      image.draggable = false;
    }
    canvas.append(content);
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
      // 滚动条在放大后出现时，HTML 子文档的布局尺寸仍按阅读区域的外框计算。
      const availableWidth = (embedded ? stage.offsetWidth : stage.clientWidth) - 32;
      const availableHeight = (embedded ? stage.offsetHeight : stage.clientHeight) - 32;
      const measuredWidth = Number(source.dataset.naturalWidth);
      const measuredHeight = Number(source.dataset.naturalHeight);
      const naturalWidth = embedded
        ? Number.isFinite(measuredWidth) && measuredWidth >= 48
          ? measuredWidth
          : Math.max(origin.width, availableWidth, 1)
        : image?.naturalWidth || (isImage ? source.naturalWidth : 0) || 1;
      const naturalHeight = embedded
        ? Number.isFinite(measuredHeight) && measuredHeight >= 48
          ? measuredHeight
          : Math.max(origin.height, availableHeight, 1)
        : image?.naturalHeight || (isImage ? source.naturalHeight : 0) || 1;
      const scale = Math.max(
        0,
        Math.min(availableWidth / naturalWidth, availableHeight / naturalHeight, 1),
      );
      const factor = scale * zoom;
      content.style.width = `${Math.max(1, naturalWidth * factor)}px`;
      if (work) {
        content.style.height = `${Math.max(1, naturalHeight * factor)}px`;
        work.style.width = `${naturalWidth}px`;
        work.style.height = `${naturalHeight}px`;
        work.style.transform = `scale(${factor})`;
      } else if (inlineWork) {
        if (inlineVector) {
          content.style.height = 'auto';
          inlineWork.style.width = '100%';
          inlineWork.style.height = 'auto';
          inlineWork.style.transform = '';
        } else {
          content.style.height = `${Math.max(1, naturalHeight * factor)}px`;
          inlineWork.style.width = `${naturalWidth}px`;
          inlineWork.style.height = `${naturalHeight}px`;
          inlineWork.style.transform = `scale(${factor})`;
        }
      } else {
        large.style.height = 'auto';
      }
    };
    connectMediaGestures(stage, canvas, (factor, from, to) => {
      if (disposed || closing || (!embedded && !image?.naturalWidth) || !Number.isFinite(factor)) return;
      opened = true;
      finishOpening();
      const before = content.getBoundingClientRect();
      if (before.width <= 0 || before.height <= 0) return;
      const x = (from.x - before.left) / before.width;
      const y = (from.y - before.top) / before.height;
      zoom = Math.min(8, Math.max(0.5, zoom * factor));
      fit();
      const after = content.getBoundingClientRect();
      // 保持两指中点下的内容，同时跟随中点移动。
      stage.scrollBy(after.left + x * after.width - to.x, after.top + y * after.height - to.y);
    });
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
          // 已被新操作取代的动画不能结束后续操作。
        },
      );
    };
    const makeFlight = (rect: DOMRect, image: HTMLImageElement) => {
      flight = document.createElement('div');
      flight.className = 'media-flight';
      flight.setAttribute('aria-hidden', 'true');
      // 对话框没有 transform，fixed 坐标仍相对于视口。
      flight.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;transform-origin:center;`;
      flight.style.backgroundImage = `url(${JSON.stringify(image.currentSrc || image.src)})`;
      dialog.append(flight);
      large.style.opacity = '0';
      return flight;
    };
    const openImage = () => {
      if (disposed || closing || opened || !image?.naturalWidth) return;
      opened = true;
      fit();
      const target = large.getBoundingClientRect();
      if (preference.matches || origin.width <= 0 || origin.height <= 0 || target.width <= 0 || target.height <= 0) {
        finishOpening();
        return;
      }
      runMotion(
        makeFlight(target, image),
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
    const zoomMedia = (value: number, resetScroll = false) => {
      if (disposed || closing) return;
      const previous = (flight ?? large).getBoundingClientRect();
      opened = true;
      finishOpening();
      zoom = value;
      fit();
      if (resetScroll) stage.scrollTo(0, 0);
      const target = large.getBoundingClientRect();
      if (!image?.naturalWidth || previous.width <= 0 || previous.height <= 0 || target.width <= 0 || target.height <= 0)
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
    action('缩小', () => zoomMedia(Math.max(0.5, zoom / 1.5)));
    action('放大', () => zoomMedia(Math.min(8, zoom * 1.5)));
    action('适应窗口', () => zoomMedia(1, true));
    const requestClose = () => {
      if (disposed || closing) return;
      const previous = (flight ?? large).getBoundingClientRect();
      cancelMotion();
      closing = true;
      dialog.dataset.mediaState = 'closing';
      const target = source.getBoundingClientRect();
      if (
        source.isConnected &&
        image?.naturalWidth &&
        previous.width > 0 &&
        previous.height > 0 &&
        target.width > 0 &&
        target.height > 0
      ) {
        runMotion(
          makeFlight(previous, image),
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
    const load = () => {
      if (disposed || closing) return;
      if (!opened) openImage();
      else if (dialog.dataset.mediaState !== 'opening') resizeImage();
    };
    if (!embedded && image && isImage) {
      activeImage = source;
      updateImage = () => {
        if (disposed || closing) return;
        opened = true;
        finishOpening();
        image.src = source.src;
        if (image.complete) fit();
      };
      image.addEventListener('load', load);
      image.src = source.src;
    }
    const themeObserver = inlineWork
      ? new MutationObserver(() => syncInlineHtmlWorkTheme(inlineWork, currentThemePreference()))
      : undefined;
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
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
      themeObserver?.disconnect();
      image?.removeEventListener('load', load);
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
    if (image?.complete) openImage();
    if (embedded || preference.matches) finishOpening();
  });
}
