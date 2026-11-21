import type { Editor } from '@tiptap/react';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { authSession } from '../../auth/auth-client';
import { rememberHtmlDialogTrigger } from '../../html/html-dialog';
import type { HtmlDraft } from '../../html/html-draft-store';
import { decodeHtmlInput } from '../../html/html-input';
import type { SlashSession } from '../menus/editor-menu-commands';
import {
  captureHtmlInsertionTarget,
  type HtmlInsertionTarget,
  insertHtmlAtTarget,
  mapHtmlInsertionTarget,
} from './html-insertion-target';

type HtmlInsertAttrs = Parameters<typeof insertHtmlAtTarget>[2];

export interface HtmlInsertionSession {
  owner: string;
  target: HtmlInsertionTarget;
  initial?: HtmlDraft;
  sessionCurrent: () => boolean;
}

export function useHtmlInsertionSession({
  editorRef,
  ownerRef,
  owner,
  editable,
  composingRef,
}: {
  editorRef: RefObject<Editor | null>;
  ownerRef: RefObject<{ owner: string; editable: boolean }>;
  owner: string;
  editable: boolean;
  composingRef: RefObject<boolean>;
}) {
  const [htmlSession, setHtmlSession] = useState<HtmlInsertionSession | null>(null);
  const htmlSessionRef = useRef<HtmlInsertionSession | null>(null);
  const htmlReadGeneration = useRef(0);
  const [htmlInputError, setHtmlInputError] = useState('');

  useEffect(() => {
    const unsubscribe = authSession.subscribe(event => {
      if (event !== 'signed-out') return;
      htmlReadGeneration.current += 1;
      htmlSessionRef.current = null;
      setHtmlSession(null);
    });
    return () => {
      htmlReadGeneration.current += 1;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (htmlSessionRef.current && (htmlSessionRef.current.owner !== owner || !editable)) {
      htmlSessionRef.current = null;
      setHtmlSession(null);
    }
    htmlReadGeneration.current += 1;
  }, [owner, editable]);

  const openHtml = useCallback(
    async (options: { slash?: SlashSession; position?: number; file?: File; trigger?: HTMLElement } = {}) => {
      const currentEditor = editorRef.current;
      if (
        !currentEditor ||
        !currentEditor.isEditable ||
        !ownerRef.current.editable ||
        composingRef.current ||
        htmlSessionRef.current
      )
        return;
      const currentOwner = ownerRef.current.owner;
      const sessionCurrent = authSession.createSessionGuard();
      const request = ++htmlReadGeneration.current;
      let pending: HtmlInsertionSession | undefined;
      let displayed = false;
      try {
        const target = captureHtmlInsertionTarget(currentEditor, options.slash, options.position);
        pending = { owner: currentOwner, target, sessionCurrent };
        htmlSessionRef.current = pending;
        rememberHtmlDialogTrigger(options.trigger ?? currentEditor.view.dom);
        let initial: HtmlDraft | undefined;
        if (options.file) {
          const bytes = new Uint8Array(await options.file.arrayBuffer());
          const input = decodeHtmlInput(bytes, options.file.name);
          if (
            request !== htmlReadGeneration.current ||
            ownerRef.current.owner !== currentOwner ||
            !ownerRef.current.editable ||
            currentEditor.isDestroyed ||
            !sessionCurrent()
          )
            return;
          const key = `html:${currentOwner}:insert`;
          initial = {
            key,
            version: 1,
            revision: crypto.randomUUID(),
            sourceRevision: crypto.randomUUID(),
            source: input.source,
            bytes,
            filename: input.filename,
            title: input.title,
            caption: '',
            height: 420,
            externalResources: true,
            updatedAt: Date.now(),
          };
        }
        if (
          request !== htmlReadGeneration.current ||
          ownerRef.current.owner !== currentOwner ||
          !ownerRef.current.editable ||
          currentEditor.isDestroyed ||
          !sessionCurrent()
        )
          return;
        setHtmlInputError('');
        const next = { owner: currentOwner, target, sessionCurrent, ...(initial ? { initial } : {}) };
        htmlSessionRef.current = next;
        setHtmlSession(next);
        displayed = true;
      } catch (error) {
        if (request === htmlReadGeneration.current && ownerRef.current.owner === currentOwner && sessionCurrent())
          setHtmlInputError(error instanceof Error ? error.message : '无法读取 HTML 文件，请重试。');
      } finally {
        if (!displayed && htmlSessionRef.current === pending) htmlSessionRef.current = null;
      }
    },
    [composingRef, editorRef, ownerRef],
  );

  const mapHtmlTargets = useCallback((transactions: readonly Editor['state']['tr'][]) => {
    if (!htmlSessionRef.current) return;
    for (const current of transactions) {
      mapHtmlInsertionTarget(htmlSessionRef.current.target, current);
    }
  }, []);

  const closeHtml = useCallback(() => {
    htmlSessionRef.current = null;
    setHtmlSession(null);
  }, []);

  const submitHtml = useCallback(
    (editor: Editor, session: HtmlInsertionSession, attrs: HtmlInsertAttrs) => {
      if (
        htmlSessionRef.current !== session ||
        ownerRef.current.owner !== session.owner ||
        !ownerRef.current.editable ||
        !session.sessionCurrent()
      )
        throw new Error('插入位置已失效，编辑会话已改变；HTML 草稿已保留。');
      insertHtmlAtTarget(editor, session.target, attrs);
    },
    [ownerRef],
  );

  return {
    htmlSession,
    htmlInputError,
    setHtmlInputError,
    openHtml,
    mapHtmlTargets,
    closeHtml,
    submitHtml,
  };
}
