import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { configureDesktopDeparture } from '../../platform/desktop-lifecycle';
import { confirmAction } from '../../ui/confirm-action';
import { authSession } from '../auth/auth-client';
import type { AuthSession } from '../auth/auth-session';
import { createDocumentApi } from '../documents/use-document';
import { createDocumentSearchApi } from '../search/use-document-search';
import { createPluginRequests, postToolMessage, type ToolItem } from './protocol';

export type ToolSession = Pick<AuthSession, 'hasSession'> & Partial<Pick<AuthSession, 'subscribe'>>;
export const pendingCaptureEvent = 'dontstool:prefill-capture';
// Queue belongs to this page only. It never enters navigation URLs or a server write.
let queuedCaptureText = '';
export function takeCaptureText() {
  return queuedCaptureText;
}
export function clearCaptureText() {
  queuedCaptureText = '';
  window.dispatchEvent(new Event(pendingCaptureEvent));
}
export async function confirmCaptureQueueDeparture() {
  if (!queuedCaptureText) return true;
  if (
    !(await confirmAction('从 DontsTool 带入的内容尚未加入草稿。放弃这段内容并离开吗？', {
      confirmLabel: '放弃并离开',
      cancelLabel: '继续收集',
    }))
  )
    return false;
  clearCaptureText();
  return true;
}

export function ToolBridge({ children, session = authSession }: { children: ReactNode; session?: ToolSession }) {
  const backend = useBackendClient();
  const surface = useRef<HTMLDivElement>(null);
  const guards = useRef(new Map<symbol, () => Promise<boolean>>());
  const [registry] = useState(() => {
    const register = (guard: () => Promise<boolean>) => {
      const key = Symbol();
      guards.current.set(key, guard);
      return () => {
        guards.current.delete(key);
      };
    };
    return register;
  });
  useLayoutEffect(() => {
    configureDesktopDeparture(registry);
    return () => configureDesktopDeparture(undefined);
  }, [registry]);
  useEffect(() => {
    let generation = 0;
    let closeGeneration = 0;
    let interactionLocked = false;
    let pendingClose: { generation: number; lock: boolean; promise: Promise<boolean> } | undefined;
    let frozenDialogs: { dialog: HTMLDialogElement; wasInert: boolean }[] = [];
    const restoreDialogs = () => {
      for (const { dialog, wasInert } of frozenDialogs) {
        if (!wasInert) dialog.removeAttribute('inert');
      }
      frozenDialogs = [];
    };
    const resumeInteraction = () => {
      closeGeneration++;
      pendingClose = undefined;
      interactionLocked = false;
      surface.current?.removeAttribute('inert');
      document.documentElement.removeAttribute('inert');
      restoreDialogs();
    };
    const unsubscribe = session.subscribe?.(event => {
      if (event === 'signed-out') {
        generation++;
        clearCaptureText();
      }
      postToolMessage({ type: 'authChanged' });
    });
    const documents = createDocumentApi(backend);
    const search = createDocumentSearchApi(backend);
    const request = createPluginRequests({
      authenticated: () => session.hasSession(),
      search: async query => {
        const start = generation;
        let items: ToolItem[];
        if (!query.trim())
          items = (await documents.listDocumentTree()).map(item => ({ id: item.id, title: item.title }));
        else {
          const page = await search.searchDocuments(query.trim(), null, new AbortController().signal, {
            scope: 'documents',
          });
          items = page.items.flatMap(item =>
            item.type === 'capture' ? [] : [{ id: item.documentId, title: item.title, excerpt: item.snippet }],
          );
        }
        return generation === start ? items : [];
      },
      resumeInteraction,
      prepareClose: lock => {
        if (interactionLocked) return Promise.resolve(true);
        if (pendingClose) {
          pendingClose.lock ||= !!lock;
          return pendingClose.promise;
        }
        const transaction = { generation: closeGeneration, lock: !!lock, promise: Promise.resolve(false) };
        pendingClose = transaction;
        const previousFocus = document.activeElement;
        surface.current?.setAttribute('inert', '');
        // showModal() dialogs escape ancestor inertness. Freeze existing dialogs
        // themselves; newly created departure confirmations stay interactive.
        frozenDialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].map(dialog => ({
          dialog,
          wasInert: dialog.hasAttribute('inert'),
        }));
        for (const { dialog } of frozenDialogs) dialog.setAttribute('inert', '');
        const current = () => transaction.generation === closeGeneration;
        const run = async () => {
          try {
            const snapshot = [...guards.current.entries()].reverse();
            for (const [key, guard] of snapshot) {
              if (guards.current.has(key) && !(await guard())) return false;
              if (!current()) return false;
            }
            if ([...guards.current.keys()].some(key => !snapshot.some(([checked]) => checked === key))) return false;
            if (!(await confirmCaptureQueueDeparture()) || !current()) return false;
            if (transaction.lock) {
              interactionLocked = true;
              document.documentElement.setAttribute('inert', '');
            }
            return true;
          } finally {
            // A timed-out old transaction must not thaw or lock its replacement.
            if (current() && pendingClose === transaction) {
              pendingClose = undefined;
              surface.current?.removeAttribute('inert');
              if (!interactionLocked) {
                restoreDialogs();
                if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
                  previousFocus.focus({ preventScroll: true });
              }
            }
          }
        };
        transaction.promise = run();
        return transaction.promise;
      },
      prefill: async text => {
        if (!text.trim() || text.length > 20000 || queuedCaptureText) return false;
        queuedCaptureText = text;
        window.dispatchEvent(new Event(pendingCaptureEvent));
        return true;
      },
    });
    window.dontsToolPlugin = { request };
    postToolMessage({ type: 'ready', version: 1 });
    let lastScheme: string | undefined;
    const reportAppearance = () => {
      const scheme = document.documentElement.dataset.theme;
      if ((scheme === 'light' || scheme === 'dark') && scheme !== lastScheme) {
        lastScheme = scheme;
        postToolMessage({ type: 'appearance', scheme });
      }
    };
    const appearance = new MutationObserver(reportAppearance);
    appearance.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    reportAppearance();
    return () => {
      appearance.disconnect();
      unsubscribe?.();
      if (window.dontsToolPlugin?.request === request) delete window.dontsToolPlugin;
      resumeInteraction();
    };
  }, [backend, session, registry]);
  return (
    <div ref={surface} className="tool-plugin-root">
      {children}
    </div>
  );
}
