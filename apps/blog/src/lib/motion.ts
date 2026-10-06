import { enhanceDisclosures, finishDisclosures } from './disclosure';
import { enhanceReadingMotion, resetReadingMotion } from './reading-motion';

let initialized = false;

export function enhanceMotion(root: ParentNode = document) {
  enhanceDisclosures(root);
  enhanceReadingMotion();
}

export function initializeMotion() {
  if (initialized) return;
  initialized = true;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const finishAnimations = () => {
    finishDisclosures();
  };
  reduced.addEventListener('change', finishAnimations, { signal });
  const header = document.querySelector<HTMLElement>('.site-header');
  const panel = document.querySelector<HTMLElement>('.navigation-panel');
  const menu = document.querySelector<HTMLButtonElement>('.menu-toggle');
  if (header && panel && menu) {
    const mobile = matchMedia('(max-width: 640px)');
    header.dataset.enhanced = 'true';
    if (header.parentElement) header.parentElement.dataset.enhanced = 'true';
    let expanded = false;
    let previous = window.scrollY;
    let frame = 0;
    const setMenu = (open: boolean, focus = false) => {
      expanded = open;
      header.dataset.menuOpen = String(open);
      menu.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-label', open ? '关闭导航' : '展开导航');
      panel.inert = mobile.matches && !open;
      if (open) header.dataset.visible = 'true';
      if (focus) menu.focus({ preventScroll: true });
    };
    const syncViewport = () => {
      menu.hidden = !mobile.matches;
      setMenu(false);
    };
    syncViewport();
    mobile.addEventListener('change', syncViewport, { signal });
    menu.addEventListener('click', () => setMenu(!expanded), { signal });
    document.addEventListener(
      'keydown',
      event => {
        if (event.key === 'Escape' && expanded) setMenu(false, true);
      },
      { signal },
    );
    document.addEventListener(
      'click',
      event => {
        if (expanded && event.target instanceof Node && !header.contains(event.target)) setMenu(false);
      },
      { signal },
    );
    header.addEventListener(
      'focusout',
      event => {
        if (expanded && event.relatedTarget instanceof Node && !header.contains(event.relatedTarget)) setMenu(false);
      },
      { signal },
    );
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      header.dataset.scrolled = String(y > 20);
      if (y < 350 || expanded || header.contains(document.activeElement)) header.dataset.visible = 'true';
      else if (Math.abs(y - previous) > 3) header.dataset.visible = String(y < previous);
      previous = y;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    header.addEventListener(
      'focusin',
      () => {
        header.dataset.visible = 'true';
      },
      { signal },
    );
    window.addEventListener('scroll', schedule, { passive: true, signal });
    window.addEventListener('pageshow', schedule, { signal });
    window.addEventListener(
      'pagehide',
      () => {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        setMenu(false);
      },
      { signal },
    );
    update();
  }
  enhanceMotion();
  window.addEventListener(
    'pagehide',
    event => {
      finishAnimations();
      resetReadingMotion();
      if (!event.persisted) lifecycle.abort();
    },
    { signal },
  );
  window.addEventListener(
    'pageshow',
    event => {
      if (event.persisted) enhanceMotion();
    },
    { signal },
  );
}
