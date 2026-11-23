import { revealHeading } from './disclosure';

let disposeReading: (() => void) | undefined;
let readingNode: HTMLElement | undefined;

export function resetReadingMotion() {
  disposeReading?.();
  disposeReading = undefined;
  readingNode = undefined;
}

function focusHeading(heading: HTMLElement) {
  const temporary = !heading.hasAttribute('tabindex');
  if (temporary) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  if (temporary) heading.addEventListener('blur', () => heading.removeAttribute('tabindex'), { once: true });
}

export function jumpToHeading(heading: HTMLElement) {
  revealHeading(heading);
  heading.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'start',
  });
  focusHeading(heading);
}

export function enhanceReadingMotion() {
  const prose = document.querySelector<HTMLElement>(
    '.article-layout .prose, .reading-page .prose, #preview-root .prose',
  );
  const article = prose?.closest<HTMLElement>('article, .reading-page, .home-sections');
  if (article && article === readingNode) return;
  resetReadingMotion();
  if (!article || !prose) return;
  readingNode = article;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const mobile = matchMedia('(max-width: 900px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const heading = article.querySelector<HTMLElement>('h1');
  const headings = [...prose.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')];
  const desktopLinks = [...document.querySelectorAll<HTMLAnchorElement>('.toc nav a')];
  const actions = document.createElement('div');
  actions.className = 'reading-actions';
  const top = document.createElement('button');
  top.type = 'button';
  top.className = 'back-to-top';
  top.setAttribute('aria-label', '回到顶部');
  top.dataset.visible = 'false';
  top.tabIndex = -1;
  const percent = document.createElement('span');
  percent.className = 'reading-progress';
  percent.setAttribute('role', 'progressbar');
  percent.setAttribute('aria-label', '阅读进度');
  percent.setAttribute('aria-valuemin', '0');
  percent.setAttribute('aria-valuemax', '100');
  percent.textContent = '0%';
  const up = document.createElement('span');
  up.className = 'back-to-top-arrow';
  up.setAttribute('aria-hidden', 'true');
  up.textContent = '↑';
  top.append(percent, up);
  actions.append(top);
  document.body.append(actions);
  top.addEventListener(
    'click',
    () => {
      window.scrollTo({ top: 0, behavior: reduced.matches ? 'instant' : 'smooth' });
      if (heading) focusHeading(heading);
    },
    { signal },
  );

  let drawer: HTMLDialogElement | undefined;
  let drawerButton: HTMLButtonElement | undefined;
  let drawerAnimation: Animation | undefined;
  let previousOverflow = '';
  let scrollLocked = false;
  let closing = false;
  let suppressReturnFocus = false;
  const restoreDrawer = () => {
    if (scrollLocked) {
      document.body.style.overflow = previousOverflow;
      scrollLocked = false;
    }
    drawerButton?.setAttribute('aria-expanded', 'false');
    if (drawer) drawer.dataset.closing = 'false';
    closing = false;
    if (!suppressReturnFocus && drawerButton?.isConnected && !drawerButton.hidden)
      drawerButton.focus({ preventScroll: true });
  };
  const finishClose = () => {
    drawerAnimation?.cancel();
    drawerAnimation = undefined;
    drawer?.close();
    restoreDrawer();
  };
  const closeDrawer = (immediate = false) => {
    if (!drawer?.open) return;
    if (closing) {
      if (immediate) finishClose();
      return;
    }
    closing = true;
    drawerAnimation?.cancel();
    drawerAnimation = undefined;
    if (immediate || reduced.matches) {
      finishClose();
      return;
    }
    drawer.dataset.closing = 'true';
    drawerAnimation = drawer.animate(
      [
        { transform: 'translateX(0)', opacity: 1 },
        { transform: 'translateX(100%)', opacity: 0 },
      ],
      { duration: 300, easing: 'cubic-bezier(.2, 0, .2, 1)' },
    );
    drawerAnimation.onfinish = finishClose;
  };
  const drawerLinks: HTMLAnchorElement[] = [];
  if (headings.length) {
    article.dataset.readingEnhanced = 'true';
    drawerButton = document.createElement('button');
    drawerButton.type = 'button';
    drawerButton.className = 'toc-toggle';
    drawerButton.setAttribute('aria-label', '打开文章目录');
    drawerButton.setAttribute('aria-haspopup', 'dialog');
    drawerButton.setAttribute('aria-expanded', 'false');
    drawerButton.textContent = '☷';
    actions.prepend(drawerButton);
    drawer = document.createElement('dialog');
    drawer.className = 'toc-drawer';
    drawer.setAttribute('aria-label', '文章目录');
    const title = document.createElement('h2');
    title.textContent = '此页目录';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'drawer-close';
    close.setAttribute('aria-label', '关闭文章目录');
    close.textContent = '×';
    const drawerHeader = document.createElement('div');
    drawerHeader.className = 'drawer-header';
    drawerHeader.append(title, close);
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', '文章目录');
    for (const target of headings) {
      const link = document.createElement('a');
      link.href = `#${encodeURIComponent(target.id)}`;
      link.textContent = target.textContent;
      if (Number(target.tagName.slice(1)) > 2) link.className = 'nested';
      link.addEventListener(
        'click',
        event => {
          event.preventDefault();
          suppressReturnFocus = true;
          closeDrawer(true);
          if (!article.closest('#preview-root')) history.pushState(null, '', link.hash);
          jumpToHeading(target);
        },
        { signal },
      );
      drawerLinks.push(link);
      nav.append(link);
    }
    drawer.append(drawerHeader, nav);
    document.body.append(drawer);
    const currentDrawer = drawer;
    const opener = drawerButton;
    opener.addEventListener(
      'click',
      () => {
        if (currentDrawer.open) return;
        closing = false;
        suppressReturnFocus = false;
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        scrollLocked = true;
        currentDrawer.showModal();
        opener.setAttribute('aria-expanded', 'true');
        close.focus({ preventScroll: true });
        if (!reduced.matches) {
          drawerAnimation = currentDrawer.animate(
            [
              { transform: 'translateX(100%)', opacity: 0 },
              { transform: 'translateX(0)', opacity: 1 },
            ],
            { duration: 300, easing: 'cubic-bezier(.2, 0, .2, 1)' },
          );
        }
      },
      { signal },
    );
    close.addEventListener('click', () => closeDrawer(), { signal });
    currentDrawer.addEventListener(
      'cancel',
      event => {
        event.preventDefault();
        closeDrawer();
      },
      { signal },
    );
    currentDrawer.addEventListener(
      'click',
      event => {
        if (event.target === currentDrawer) closeDrawer();
      },
      { signal },
    );
    currentDrawer.addEventListener(
      'close',
      () => {
        // 原生关闭事件会延后处理；旧事件不能关闭刚重新打开的抽屉。
        if (currentDrawer.open || !scrollLocked) return;
        drawerAnimation?.cancel();
        drawerAnimation = undefined;
        restoreDrawer();
      },
      { signal },
    );
    const syncViewport = () => {
      opener.hidden = !mobile.matches;
      if (!mobile.matches) {
        suppressReturnFocus = true;
        closeDrawer(true);
      }
    };
    syncViewport();
    mobile.addEventListener('change', syncViewport, { signal });
    reduced.addEventListener(
      'change',
      () => {
        if (!reduced.matches) return;
        if (closing) finishClose();
        else {
          drawerAnimation?.cancel();
          drawerAnimation = undefined;
        }
      },
      { signal },
    );
  }

  let frame = 0;
  const update = () => {
    frame = 0;
    if (!article.isConnected) {
      resetReadingMotion();
      return;
    }
    const y = window.scrollY;
    const start = prose.getBoundingClientRect().top + y - 125;
    const end = prose.getBoundingClientRect().bottom + y - window.innerHeight;
    const atBottom = y + window.innerHeight >= document.documentElement.scrollHeight - 2;
    const progress = atBottom
      ? 100
      : Math.round(Math.max(0, Math.min(1, (y - start) / Math.max(1, end - start))) * 100);
    const visible =
      y > 180 &&
      (article.querySelector('.article-header')?.getBoundingClientRect().bottom ?? prose.getBoundingClientRect().top) <
        125;
    top.dataset.visible = String(visible);
    top.dataset.ended = String(progress === 100);
    top.tabIndex = visible ? 0 : -1;
    if (percent.textContent !== `${progress}%`) percent.textContent = `${progress}%`;
    percent.setAttribute('aria-valuenow', String(progress));
    top.setAttribute('aria-description', `阅读进度 ${progress}%`);
    let active: HTMLElement | undefined;
    for (const target of headings)
      if (target.getClientRects().length && target.getBoundingClientRect().top <= 130) active = target;
    if (atBottom) active = headings.filter(target => target.getClientRects().length).at(-1);
    for (const link of [...desktopLinks, ...drawerLinks]) {
      const current = active?.id === decodeURIComponent(link.hash.slice(1));
      if (current) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    const toc = document.querySelector<HTMLElement>('.toc');
    toc?.style.setProperty('--reading-progress', `${progress}%`);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  const resize = new ResizeObserver(schedule);
  resize.observe(article);
  resize.observe(prose);
  window.addEventListener('scroll', schedule, { passive: true, signal });
  window.addEventListener('resize', schedule, { signal });
  window.addEventListener('hashchange', schedule, { signal });
  window.addEventListener('pageshow', schedule, { signal });
  update();
  disposeReading = () => {
    if (frame) cancelAnimationFrame(frame);
    resize.disconnect();
    suppressReturnFocus = true;
    drawerAnimation?.cancel();
    drawer?.close();
    restoreDrawer();
    lifecycle.abort();
    drawerAnimation?.cancel();
    drawer?.remove();
    actions.remove();
    delete article.dataset.readingEnhanced;
    for (const link of desktopLinks) link.removeAttribute('aria-current');
  };
}
