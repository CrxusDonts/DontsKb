import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { legacyAgentEnabled } from '../../app/capabilities';
import { useApiClient, useBackendClient } from '../../app/providers';
import { createAssetApi } from '../assets/asset-api';
import { AssetUploadController } from '../assets/asset-upload-controller';
import { authSession } from '../auth/auth-client';
import type { AgentContext, AgentMode, AgentProposal } from './agent-types';
import { useDurableAgentDrafts } from './use-durable-agent-drafts';
export interface AgentApplication {
  proposal: AgentProposal;
  conversationId: string;
}
export function applicationIsPending(application: AgentApplication | null | undefined) {
  return application?.proposal.status === 'pending' || application?.proposal.status === 'executing';
}
export interface AgentDraft {
  mode?: AgentMode;
  editTargetDocumentId?: string | undefined;
  replyToTaskId?: string | undefined;
  excludedCurrentDocumentIds?: string[];
  selectionPreparing?: boolean;
  selectionError?: string;
  selectionOperationId?: string | undefined;
  refineProposalId?: string | undefined;
  text: string;
  contexts: AgentContext[];
  modelId: string;
}
export interface AgentSendFeedback {
  phase: 'preparing' | 'sending' | 'waiting';
  draft: AgentDraft;
  owner: string;
}
const emptyDraft: AgentDraft = { text: '', contexts: [], modelId: '', mode: 'auto', excludedCurrentDocumentIds: [] };
export function attachSelectionToAgent(context: Omit<AgentContext, 'kind'>) {
  if (!legacyAgentEnabled) return;
  window.dispatchEvent(new CustomEvent('dontskb:agent-context', { detail: { ...context, kind: 'selection' } }));
}
function useAgentSession() {
  const [application, publishApplication] = useState<AgentApplication | null>(null);
  const applicationRef = useRef<AgentApplication | null>(null);
  const applicationRequest = useRef(false);
  function setApplication(value: AgentApplication | null) {
    applicationRef.current = value;
    publishApplication(value);
  }
  useEffect(
    () =>
      authSession.subscribe(event => {
        if (event === 'signed-out') {
          setApplication(null);
          applicationRequest.current = false;
        }
      }),
    [],
  );
  const api = useApiClient();
  const assetClient = useBackendClient();
  const uploadController = useMemo(() => new AssetUploadController(createAssetApi(assetClient)), [assetClient]);
  const { conversationId, selectConversation, drafts, setDrafts, draftProtection, mobile } = useDurableAgentDrafts(api);
  const selectionVersion = useRef(0);
  const interactionVersion = useRef(0);
  const pendingSends = useRef(new Map<string, { operationId: string; conversationId: string }>());
  const pendingResumes = useRef(new Map<string, string>());
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<AgentSendFeedback | null>(null);
  function setConversationId(id: string | null) {
    selectionVersion.current++;
    selectConversation(id);
  }
  function beginSend(draft: AgentDraft) {
    if (sendingRef.current) return false;
    sendingRef.current = true;
    setSending(true);
    setSendFeedback({ phase: 'preparing', draft, owner: conversationId ?? 'new' });
    return true;
  }
  function updateSendFeedback(update: Pick<AgentSendFeedback, 'phase'> & { owner?: string }) {
    setSendFeedback(current => (current ? { ...current, ...update } : current));
  }
  function endSend() {
    sendingRef.current = false;
    setSending(false);
    setSendFeedback(null);
  }
  const [, refreshUploads] = useState(0);
  const uploadOwners = useRef<Record<string, string>>({});
  const key = conversationId ?? 'new';
  const keyRef = useRef(key);
  keyRef.current = key;
  useEffect(() => uploadController.subscribe(() => refreshUploads(value => value + 1)), [uploadController]);
  useEffect(
    () => () => {
      for (const upload of uploadController.all()) uploadController.remove(upload.id);
    },
    [uploadController],
  );
  useEffect(
    () =>
      authSession.subscribe(event => {
        if (event === 'signed-out') {
          for (const upload of uploadController.all()) uploadController.remove(upload.id);
          if (mobile) selectionVersion.current++;
          else {
            setConversationId(null);
            setDrafts({});
          }
          pendingSends.current.clear();
          pendingResumes.current.clear();
          endSend();
        }
      }),
    [uploadController, mobile],
  );
  useEffect(() => {
    const attach = (event: Event) => {
      const context = (event as CustomEvent<AgentContext>).detail;
      if (context.kind === 'selection') interactionVersion.current++;
      setDrafts(previous => {
        const owner = keyRef.current;
        const current = previous[owner] ?? emptyDraft;
        return {
          ...previous,
          [owner]: {
            ...current,
            ...(context.kind === 'selection'
              ? { selectionOperationId: undefined, selectionPreparing: false, selectionError: '' }
              : {}),
            contexts: [...current.contexts, structuredClone(context)].slice(0, 12),
          },
        };
      });
    };
    window.addEventListener('dontskb:agent-context', attach);
    return () => window.removeEventListener('dontskb:agent-context', attach);
  }, []);
  useEffect(() => {
    const command = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          context: AgentContext;
          mode: AgentMode;
          text?: string;
          preparing?: boolean;
          error?: string;
          operationId?: string;
          settled?: boolean;
        }>
      ).detail;
      if (!detail.settled) interactionVersion.current++;
      setDrafts(previous => {
        const owner = detail.settled
          ? Object.keys(previous).find(key => previous[key]?.selectionOperationId === detail.operationId)
          : keyRef.current;
        if (!owner) return previous;
        const current = previous[owner] ?? emptyDraft;
        return {
          ...previous,
          [owner]: {
            ...current,
            mode: detail.mode,
            editTargetDocumentId: detail.mode === 'edit' ? detail.context.documentId : undefined,
            refineProposalId: undefined,
            replyToTaskId: undefined,
            selectionPreparing: detail.preparing ?? false,
            selectionError: detail.error ?? '',
            ...(detail.operationId ? { selectionOperationId: detail.operationId } : {}),
            contexts: [
              structuredClone(detail.context),
              ...current.contexts.filter(
                item => item.kind !== 'selection' || item.documentId !== detail.context.documentId,
              ),
            ].slice(0, 12),
            ...(detail.text && !detail.preparing
              ? {
                  text: detail.settled
                    ? current.text
                    : current.text.trim()
                      ? `${current.text}\n${detail.text}`
                      : detail.text,
                }
              : detail.text
                ? { text: current.text.trim() ? `${current.text}\n${detail.text}` : detail.text }
                : {}),
          },
        };
      });
    };
    window.addEventListener('dontskb:agent-command', command);
    return () => window.removeEventListener('dontskb:agent-command', command);
  }, []);
  const draft = drafts[key] ?? emptyDraft;
  const uploads = uploadController.all().filter(upload => uploadOwners.current[upload.id] === key);
  function updateDraft(update: Partial<AgentDraft>) {
    const cancelsSelection = 'mode' in update || 'editTargetDocumentId' in update || 'contexts' in update;
    if (cancelsSelection || 'refineProposalId' in update || 'replyToTaskId' in update) interactionVersion.current++;
    setDrafts(previous => ({
      ...previous,
      [key]: {
        ...(previous[key] ?? emptyDraft),
        ...(cancelsSelection ? { selectionOperationId: undefined, selectionPreparing: false, selectionError: '' } : {}),
        ...update,
      },
    }));
  }
  function addContext(context: AgentContext) {
    setDrafts(previous => {
      const current = previous[key] ?? emptyDraft;
      return {
        ...previous,
        [key]: {
          ...current,
          contexts: [
            ...current.contexts.filter(item =>
              context.kind === item.kind &&
              (context.documentId ? item.documentId === context.documentId : item.assetId === context.assetId)
                ? false
                : true,
            ),
            structuredClone(context),
          ].slice(0, 12),
        },
      };
    });
  }
  function clearSubmitted(submitted: AgentDraft) {
    setDrafts(previous => {
      const current = previous[key] ?? emptyDraft;
      // A mobile send receipt acknowledges one immutable input snapshot, never later edits.
      if (mobile) {
        if (current !== submitted) return previous;
        return {
          ...previous,
          [key]: {
            ...current,
            text: '',
            contexts: [],
            mode: 'auto',
            editTargetDocumentId: undefined,
            refineProposalId: undefined,
            replyToTaskId: undefined,
            selectionOperationId: undefined,
            selectionPreparing: false,
            selectionError: '',
          },
        };
      }
      return {
        ...previous,
        [key]: {
          ...current,
          ...(current.refineProposalId === submitted.refineProposalId ? { refineProposalId: undefined } : {}),
          ...(current.replyToTaskId === submitted.replyToTaskId ? { replyToTaskId: undefined } : {}),
          ...(current.mode === submitted.mode &&
          current.refineProposalId === submitted.refineProposalId &&
          current.replyToTaskId === submitted.replyToTaskId &&
          current.selectionOperationId === submitted.selectionOperationId &&
          (current.text === submitted.text || current.editTargetDocumentId === submitted.editTargetDocumentId)
            ? { mode: 'auto', editTargetDocumentId: undefined, selectionError: '', selectionPreparing: false }
            : {}),
          text: current.text === submitted.text ? '' : current.text,
          contexts: current.contexts === submitted.contexts ? [] : current.contexts,
        },
      };
    });
  }
  function promoteConversation(id: string, expectedSelection = selectionVersion.current) {
    if (selectionVersion.current !== expectedSelection) return;
    setDrafts(previous => {
      const next = { ...previous, [id]: previous.new ?? emptyDraft };
      delete next.new;
      return next;
    });
    for (const [uploadId, owner] of Object.entries(uploadOwners.current))
      if (owner === 'new') uploadOwners.current[uploadId] = id;
    setConversationId(id);
  }
  function uploadFile(file: File) {
    const isCurrentAccount = mobile ? authSession.createSessionGuard() : () => true;
    const owner = key;
    const id = uploadController.start(file, 'attachment', (uploadId, asset) => {
      if (!isCurrentAccount()) return;
      const target = uploadOwners.current[uploadId] ?? owner;
      setDrafts(previous => {
        const current = previous[target] ?? emptyDraft;
        return {
          ...previous,
          [target]: {
            ...current,
            contexts: [
              ...current.contexts,
              { kind: 'asset', assetId: asset.id, title: asset.filename, mimeType: asset.mimeType, size: asset.size },
            ],
          },
        };
      });
      delete uploadOwners.current[uploadId];
    });
    uploadOwners.current[id] = owner;
    refreshUploads(value => value + 1);
  }
  return {
    application,
    applicationRef,
    applicationRequest,
    setApplication,
    conversationId,
    setConversationId,
    selectionVersion,
    interactionVersion,
    pendingSends,
    pendingResumes,
    sending,
    sendFeedback,
    beginSend,
    updateSendFeedback,
    endSend,
    promoteConversation,
    draft,
    draftProtection,
    updateDraft,
    addContext,
    clearSubmitted,
    uploads,
    uploadFile,
    retryUpload: (id: string) => uploadController.retry(id),
    removeUpload: (id: string) => uploadController.remove(id),
  };
}
const AgentContextStore = createContext<ReturnType<typeof useAgentSession> | null>(null);
export function AgentProvider({ children }: { children: ReactNode }) {
  if (!legacyAgentEnabled) return children;
  return <ActiveAgentProvider>{children}</ActiveAgentProvider>;
}
function ActiveAgentProvider({ children }: { children: ReactNode }) {
  const value = useAgentSession();
  return <AgentContextStore.Provider value={value}>{children}</AgentContextStore.Provider>;
}
export function useAgentSessionStore() {
  const value = useContext(AgentContextStore);
  if (!value) throw new Error('AgentPanel requires AgentProvider');
  return value;
}
export function useOptionalAgentSessionStore() {
  return useContext(AgentContextStore);
}
