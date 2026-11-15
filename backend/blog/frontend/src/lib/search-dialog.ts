import type { BackendComponents } from '@dontskb/api-client';

type BlogPostSummary = Omit<BackendComponents['schemas']['PublicBlogSummary'], 'cover'> & { cover: string | null };

type BlogPage = { items: BlogPostSummary[]; total: number; page: number; pageSize: number };

let initialized = false;

export function initializeSearch() {
  if (initialized) return;
  const dialog = document.querySelector<HTMLDialogElement>('.search-dialog');
  const trigger = document.querySelector<HTMLAnchorElement>('.header-search');
  if (!dialog || !trigger) return;
  initialized = true;
  const sitePath = `/blog/${encodeURIComponent(dialog.dataset.siteKey ?? '')}`;
  const input = dialog.querySelector<HTMLInputElement>('input')!;
  const form = dialog.querySelector<HTMLFormElement>('form')!;
  const results = dialog.querySelector<HTMLOListElement>('.search-results')!;
  const status = dialog.querySelector<HTMLElement>('.search-dialog-status')!;
  const error = dialog.querySelector<HTMLElement>('.search-dialog-error')!;
  const retry = dialog.querySelector<HTMLButtonElement>('.search-retry')!;
  const more = dialog.querySelector<HTMLButtonElement>('.search-more')!;
  const closeButton = dialog.querySelector<HTMLButtonElement>('.search-close')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let composing = false;
  let page = 0;
  let failedPage = 1;
  let total = 0;
  let loaded = 0;
  let closing = false;
  let animation: Animation | undefined;
  let previousOverflow = '';
  let scrollLocked = false;
  let returnFocus: HTMLElement | undefined;
  const query = () => input.value.trim().slice(0, 100);
  const invalidate = () => {
    generation++;
    request?.abort();
    request = undefined;
    clearTimeout(timer);
    timer = undefined;
  };
  const resetResults = () => {
    page = 0;
    total = 0;
    loaded = 0;
    results.replaceChildren();
    error.hidden = true;
    retry.hidden = true;
    more.hidden = true;
    more.disabled = false;
    results.removeAttribute('aria-busy');
  };
  const addResult = (post: BlogPostSummary) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'search-result';
    link.href = `${sitePath}/${encodeURIComponent(post.slug)}`;
    const title = document.createElement('h3');
    title.textContent = post.title;
    const summary = document.createElement('p');
    summary.className = 'search-result-summary';
    summary.textContent = post.summary;
    const meta = document.createElement('span');
    meta.className = 'search-result-meta';
    meta.textContent = `${post.publishedAt.slice(0, 10)} · ${post.readingMinutes} 分钟阅读`;
    link.append(title);
    if (post.summary) link.append(summary);
    link.append(meta);
    item.append(link);
    results.append(item);
    return link;
  };
  const search = async (nextPage = 1) => {
    if (!dialog.open || closing || composing) return;
    const action =
      document.activeElement === more || document.activeElement === retry ? document.activeElement : undefined;
    const continueFocus = (target: HTMLElement) => {
      const active = document.activeElement;
      if (action && (active === action || active === document.body || active === dialog)) target.focus();
    };
    invalidate();
    const text = query();
    if (nextPage === 1) resetResults();
    if (!text) {
      status.textContent = '输入关键词，查找已发布的文章。';
      return;
    }
    const current = generation;
    const controller = new AbortController();
    request = controller;
    failedPage = nextPage;
    error.hidden = true;
    retry.hidden = true;
    more.disabled = true;
    results.setAttribute('aria-busy', 'true');
    status.textContent = nextPage === 1 ? '正在搜索…' : '正在加载更多文章…';
    try {
      const params = new URLSearchParams({ q: text, page: String(nextPage) });
      const response = await fetch(`/api/v1/public/blog/${encodeURIComponent(dialog.dataset.siteKey ?? '')}/search?${params}`, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        cache: 'no-store',
        credentials: 'omit',
      });
      if (!response.ok) throw new Error('Search unavailable');
      const envelope = (await response.json()) as { data?: BlogPage };
      const data = envelope.data!;
      if (!data || !Array.isArray(data.items) || !Number.isFinite(data.total) || data.page !== nextPage)
        throw new Error('Invalid search response');
      if (current !== generation || !dialog.open || closing) return;
      let firstLink: HTMLAnchorElement | undefined;
      for (const post of data.items) {
        const link = addResult(post);
        firstLink ??= link;
      }
      page = data.page;
      total = data.total;
      loaded += data.items.length;
      status.textContent = total ? `找到 ${total} 篇文章` : '没有找到相关文章，换个关键词试试。';
      more.hidden = loaded >= total || data.items.length === 0 || page >= 10_000;
      continueFocus(firstLink ?? input);
    } catch {
      if (controller.signal.aborted || current !== generation || !dialog.open || closing) return;
      status.textContent = '';
      error.textContent = '暂时无法搜索，请稍后重试。';
      error.hidden = false;
      retry.hidden = false;
      more.hidden = true;
      continueFocus(retry);
    } finally {
      if (current === generation) {
        request = undefined;
        more.disabled = false;
        results.removeAttribute('aria-busy');
      }
    }
  };
  const queueSearch = () => {
    invalidate();
    resetResults();
    if (!query()) {
      status.textContent = '输入关键词，查找已发布的文章。';
      return;
    }
    status.textContent = '正在搜索…';
    timer = setTimeout(() => {
      void search();
    }, 250);
  };
  const restore = (focus = true) => {
    animation?.cancel();
    animation = undefined;
    closing = false;
    composing = false;
    delete dialog.dataset.closing;
    trigger.setAttribute('aria-expanded', 'false');
    if (scrollLocked) {
      document.body.style.overflow = previousOverflow;
      scrollLocked = false;
    }
    if (focus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };
  const finishClose = (focus = true) => {
    invalidate();
    dialog.close();
    restore(focus);
  };
  const close = (immediate = false, focus = true) => {
    invalidate();
    if (!dialog.open) {
      restore(false);
      return;
    }
    if (immediate || reduced.matches) {
      finishClose(focus);
      return;
    }
    if (closing) return;
    closing = true;
    dialog.dataset.closing = 'true';
    animation = dialog.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(8px) scale(.985)' },
      ],
      { duration: 160, easing: 'ease-out' },
    );
    animation.onfinish = () => finishClose(focus);
  };
  const open = () => {
    if (document.querySelector('dialog[open]:not(.search-dialog)')) return;
    if (closing) {
      animation?.cancel();
      animation = undefined;
      closing = false;
      delete dialog.dataset.closing;
    }
    if (!dialog.open) {
      returnFocus =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : trigger;
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      scrollLocked = true;
      dialog.showModal();
      trigger.setAttribute('aria-expanded', 'true');
    }
    input.focus({ preventScroll: true });
    input.select();
    void search();
  };
  trigger.title = '搜索文章（⌘ / Ctrl + K）';
  trigger.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'blog-search-dialog');
  trigger.setAttribute('aria-expanded', 'false');
  dialog.id = 'blog-search-dialog';
  if (location.pathname === `${sitePath}/-/search`)
    input.value = new URL(location.href).searchParams.get('q')?.slice(0, 100) ?? '';
  trigger.addEventListener(
    'click',
    event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      returnFocus = trigger;
      open();
      // 指针点击并不总会先把焦点移到打开入口上。
      returnFocus = trigger;
    },
    { signal },
  );
  closeButton.addEventListener('click', () => close(), { signal });
  dialog.addEventListener(
    'keydown',
    event => {
      if (event.isComposing || composing) return;
      if (event.key === 'Tab') {
        const targets = [
          ...dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ].filter(target => target.getClientRects().length && !target.closest('[inert]'));
        const first = targets[0];
        const last = targets.at(-1);
        const active = document.activeElement;
        if ((event.shiftKey && active === first) || (!event.shiftKey && active === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
        return;
      }
      if (event.key !== 'Escape') return;
      // 否则搜索框会先响应第一次 Escape 并清空内容。
      event.preventDefault();
      event.stopPropagation();
      close();
    },
    { signal },
  );
  dialog.addEventListener(
    'cancel',
    event => {
      event.preventDefault();
      close();
    },
    { signal },
  );
  dialog.addEventListener(
    'click',
    event => {
      if (event.target === dialog) close();
    },
    { signal },
  );
  dialog.addEventListener(
    'close',
    () => {
      if (dialog.open || !scrollLocked) return;
      invalidate();
      restore();
    },
    { signal },
  );
  form.addEventListener(
    'submit',
    event => {
      event.preventDefault();
      if (!composing) void search();
    },
    { signal },
  );
  input.addEventListener(
    'input',
    event => {
      if (!composing && !(event as InputEvent).isComposing) queueSearch();
    },
    { signal },
  );
  input.addEventListener(
    'compositionstart',
    () => {
      composing = true;
      invalidate();
    },
    { signal },
  );
  input.addEventListener(
    'compositionend',
    () => {
      composing = false;
      queueSearch();
    },
    { signal },
  );
  input.addEventListener(
    'keydown',
    event => {
      if (composing || event.isComposing || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const links = [...results.querySelectorAll<HTMLAnchorElement>('a')];
      if (!links.length) return;
      event.preventDefault();
      (event.key === 'ArrowDown' ? links[0] : links.at(-1))?.focus();
    },
    { signal },
  );
  results.addEventListener(
    'keydown',
    event => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const links = [...results.querySelectorAll<HTMLAnchorElement>('a')];
      const index = links.indexOf(document.activeElement as HTMLAnchorElement);
      if (index < 0) return;
      event.preventDefault();
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links[next]?.focus();
    },
    { signal },
  );
  retry.addEventListener(
    'click',
    () => {
      void search(failedPage);
    },
    { signal },
  );
  more.addEventListener(
    'click',
    () => {
      void search(page + 1);
    },
    { signal },
  );
  document.addEventListener(
    'keydown',
    event => {
      if (event.isComposing || composing) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open();
      }
    },
    { signal },
  );
  reduced.addEventListener(
    'change',
    () => {
      if (reduced.matches && closing) finishClose();
    },
    { signal },
  );
  window.addEventListener(
    'pagehide',
    event => {
      close(true, false);
      if (!event.persisted) lifecycle.abort();
    },
    { signal },
  );
}
