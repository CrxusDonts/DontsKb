import { isImeComposing } from '@dontskb/editor/browser/ime';

type Target = { documentId: string; blockId: string | null };

export function bindInternalReferencePreview(
  root: HTMLElement,
  enabled: () => boolean,
  emit: (type: string, fields: Record<string, unknown>) => void,
) {
  let sequence = 0;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let ignored: HTMLAnchorElement | undefined;
  let active: { anchor: HTMLAnchorElement; target: Target; requestId: number | null } | undefined;

  const card = document.createElement('div');
  card.className = 'editor-link-card editor-reference-preview';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', '页面预览');
  const title = document.createElement('strong');
  const excerpt = document.createElement('div');
  excerpt.setAttribute('aria-live', 'polite');
  const actions = document.createElement('div');
  actions.className = 'editor-link-actions';

  function link(node: EventTarget | null) {
    const anchor = node instanceof Element ? node.closest<HTMLAnchorElement>('a[data-internal-link]') : null;
    return anchor && root.contains(anchor) ? anchor : null;
  }

  function targetOf(anchor: HTMLAnchorElement): Target | null {
    const { targetDocumentId, targetBlockId } = anchor.dataset;
    return targetDocumentId ? { documentId: targetDocumentId, blockId: targetBlockId || null } : null;
  }

  function position() {
    if (!active) return;
    const rect = active.anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = card;
    card.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
    const top = rect.bottom + height + 14 <= window.innerHeight ? rect.bottom + 6 : rect.top - height - 6;
    card.style.top = `${Math.max(8, top)}px`;
  }

  function close(refocus = false) {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    const previous = active;
    active = undefined;
    card.hidden = true;
    title.textContent = '';
    excerpt.textContent = '';
    if (previous?.requestId != null) emit('cancelDocumentPreview', { requestId: previous.requestId });
    if (refocus && previous?.anchor.isConnected) {
      ignored = previous.anchor;
      previous.anchor.focus({ preventScroll: true });
    }
  }

  function request() {
    if (!active || !enabled()) return;
    active.requestId = ++sequence;
    title.textContent = '';
    excerpt.textContent = '正在加载页面…';
    retry.hidden = true;
    position();
    emit('requestDocumentPreview', { requestId: active.requestId, documentId: active.target.documentId });
  }

  function show(anchor: HTMLAnchorElement) {
    clearTimeout(hideTimer);
    if (!enabled() || anchor === ignored || active?.anchor === anchor) return;
    const target = targetOf(anchor);
    if (!target || !root.contains(anchor)) return;
    close();
    active = { anchor, target, requestId: null };
    card.hidden = false;
    request();
  }

  function action(label: string, run: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', run);
    return button;
  }

  function navigate(type: 'openInternalLink' | 'peekInternalLink', anchor: HTMLAnchorElement) {
    const target = targetOf(anchor);
    if (!target) return;
    close();
    ignored = anchor;
    emit(type, target);
  }

  function openActive(type: 'openInternalLink' | 'peekInternalLink') {
    if (active && enabled()) navigate(type, active.anchor);
  }

  const retry = action('重试', request);
  actions.append(
    retry,
    action('就地预览', () => openActive('peekInternalLink')),
    action('打开页面', () => openActive('openInternalLink')),
    action('关闭预览', () => close(true)),
  );
  card.append(title, excerpt, actions);
  document.body.append(card);

  const staysInside = (node: EventTarget | null) =>
    node instanceof Node && (card.contains(node) || active?.anchor.contains(node));
  function leave(event: MouseEvent | FocusEvent) {
    if (staysInside(event.relatedTarget)) return;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (active) hideTimer = setTimeout(() => close(), 180);
  }
  root.addEventListener('mouseover', event => {
    const anchor = link(event.target);
    if (!anchor || !enabled() || (event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) return;
    clearTimeout(showTimer);
    ignored = undefined;
    showTimer = setTimeout(() => show(anchor), 300);
  });
  root.addEventListener('mouseout', event => {
    if (link(event.target)) leave(event);
  });
  root.addEventListener('focusin', event => {
    const anchor = link(event.target);
    if (anchor) show(anchor);
    else ignored = undefined;
  });
  root.addEventListener('focusout', event => {
    if (link(event.target)) leave(event);
  });
  card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  card.addEventListener('mouseleave', leave);
  card.addEventListener('focusin', () => clearTimeout(hideTimer));
  card.addEventListener('focusout', leave);
  document.addEventListener(
    'pointerdown',
    event => {
      if (!staysInside(event.target)) close();
    },
    true,
  );
  document.addEventListener(
    'keydown',
    event => {
      if (!active || event.key !== 'Escape' || isImeComposing(event)) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    },
    true,
  );
  window.addEventListener('resize', () => close());
  window.addEventListener(
    'scroll',
    event => {
      if (!(event.target instanceof Node && card.contains(event.target))) close();
    },
    true,
  );

  return {
    close,
    refresh() {
      if (!active) return;
      const target = targetOf(active.anchor);
      if (
        !root.contains(active.anchor) ||
        target?.documentId !== active.target.documentId ||
        target?.blockId !== active.target.blockId
      )
        close();
    },
    open(anchor: HTMLAnchorElement, peek = false) {
      navigate(peek && enabled() ? 'peekInternalLink' : 'openInternalLink', anchor);
    },
    receive(requestId: number, heading?: string, summary?: string) {
      if (!active || active.requestId !== requestId || !enabled()) return;
      active.requestId = null;
      const failed = typeof heading !== 'string' || typeof summary !== 'string';
      retry.hidden = !failed;
      title.textContent = failed ? '' : heading;
      excerpt.textContent = failed ? '无法预览此页面，可能已删除、无访问权限或网络不可用。' : summary;
      position();
    },
  };
}
