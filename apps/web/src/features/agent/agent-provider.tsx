import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { createAssetApi } from '../assets/asset-api';
import { AssetUploadController } from '../assets/asset-upload-controller';
import { authSession } from '../auth/auth-client';
import type { AgentContext, AgentProposal } from './agent-types';
export interface AgentApplication {
  proposal: AgentProposal;
  conversationId: string;
}
export function applicationIsPending(application: AgentApplication | null | undefined) {
  return application?.proposal.status === 'pending' || application?.proposal.status === 'executing';
}
export interface AgentDraft {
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
const emptyDraft: AgentDraft = { text: '', contexts: [], modelId: '' };
export function attachSelectionToAgent(context: Omit<AgentContext, 'kind'>) {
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
  const uploadController = useMemo(() => new AssetUploadController(createAssetApi(api)), [api]);
  const [conversationId, selectConversation] = useState<string | null>(null);
  const selectionVersion = useRef(0);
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
  const [drafts, setDrafts] = useState<Record<string, AgentDraft>>({});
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
          setConversationId(null);
          setDrafts({});
          pendingSends.current.clear();
          pendingResumes.current.clear();
          endSend();
        }
      }),
    [uploadController],
  );
  useEffect(() => {
    const attach = (event: Event) => {
      const context = (event as CustomEvent<AgentContext>).detail;
      setDrafts(previous => {
        const owner = keyRef.current;
        const current = previous[owner] ?? emptyDraft;
        return {
          ...previous,
          [owner]: { ...current, contexts: [...current.contexts, structuredClone(context)].slice(0, 12) },
        };
      });
    };
    window.addEventListener('dontskb:agent-context', attach);
    return () => window.removeEventListener('dontskb:agent-context', attach);
  }, []);
  const draft = drafts[key] ?? emptyDraft;
  const uploads = uploadController.all().filter(upload => uploadOwners.current[upload.id] === key);
  function updateDraft(update: Partial<AgentDraft>) {
    setDrafts(previous => ({ ...previous, [key]: { ...(previous[key] ?? emptyDraft), ...update } }));
  }
  function clearSubmitted(submitted: AgentDraft) {
    setDrafts(previous => {
      const current = previous[key] ?? emptyDraft;
      return {
        ...previous,
        [key]: {
          ...current,
          ...(current.refineProposalId === submitted.refineProposalId ? { refineProposalId: undefined } : {}),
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
    const owner = key;
    const id = uploadController.start(file, 'attachment', (uploadId, asset) => {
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
    pendingSends,
    pendingResumes,
    sending,
    sendFeedback,
    beginSend,
    updateSendFeedback,
    endSend,
    promoteConversation,
    draft,
    updateDraft,
    clearSubmitted,
    uploads,
    uploadFile,
    retryUpload: (id: string) => uploadController.retry(id),
    removeUpload: (id: string) => uploadController.remove(id),
  };
}
const AgentContextStore = createContext<ReturnType<typeof useAgentSession> | null>(null);
export function AgentProvider({ children }: { children: ReactNode }) {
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
