import type { BackendComponents } from '@dontskb/api-client';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys, workspaceContentQueryRoots } from '../../../app/query-keys';
import { publishAgentWrite } from '../approval/write-recovery';
import { agentSkillsQueryKey } from '../skills/agent-skills-api';

export const ACCOUNT_PREFERENCES_REFRESH_EVENT = 'dontskb:account-preferences-refresh';

const DOCUMENT_SHARES_QUERY_KEY = ['document-shares'] as const;
const DOCUMENT_SHARE_QUERY_KEY = ['document-share'] as const;
const BLOG_QUERY_ROOT = ['blog'] as const;

export type SystemActionDomain = BackendComponents['schemas']['AgentSystemActionDetail']['domain'];

export function triggerAccountPreferencesRefresh(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(ACCOUNT_PREFERENCES_REFRESH_EVENT));
}

export function invalidateSystemActionCaches(
  cache: QueryClient,
  options: {
    domain?: SystemActionDomain | undefined;
    action?: string | undefined;
    targetId?: string | null | undefined;
    targetRef?: BackendComponents['schemas']['AgentWorkRef'] | null | undefined;
    operationId?: string | undefined;
    origin?: string | undefined;
    owner?: string | undefined;
  } = {},
): void {
  const { domain, action, targetId, targetRef, operationId, origin, owner } = options;

  const invalidateWorkspaceContent = () => {
    void cache.invalidateQueries({
      predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])),
    });
  };

  const targetDocumentId =
    targetRef?.refType === 'document'
      ? targetRef.documentId
      : domain === 'document' || domain === 'blog' || action === 'promote'
        ? (targetId ?? undefined)
        : undefined;

  if (origin && owner && operationId && targetDocumentId) {
    publishAgentWrite(origin, owner, targetDocumentId, {
      operationId,
      status: 'applied',
    });
  }

  if (!domain) {
    invalidateWorkspaceContent();
    void cache.invalidateQueries({ queryKey: queryKeys.captures.root });
    void cache.invalidateQueries({ queryKey: DOCUMENT_SHARES_QUERY_KEY });
    void cache.invalidateQueries({ queryKey: DOCUMENT_SHARE_QUERY_KEY });
    void cache.invalidateQueries({ queryKey: BLOG_QUERY_ROOT });
    void cache.invalidateQueries({ queryKey: agentSkillsQueryKey });
    void cache.invalidateQueries({ queryKey: queryKeys.settings });
    triggerAccountPreferencesRefresh();
    return;
  }

  switch (domain) {
    case 'document':
      invalidateWorkspaceContent();
      return;
    case 'capture':
      void cache.invalidateQueries({ queryKey: queryKeys.captures.root });
      if (action === 'promote' || targetRef?.refType === 'document') {
        invalidateWorkspaceContent();
      }
      return;
    case 'blog':
      void cache.invalidateQueries({ queryKey: DOCUMENT_SHARES_QUERY_KEY });
      void cache.invalidateQueries({ queryKey: DOCUMENT_SHARE_QUERY_KEY });
      void cache.invalidateQueries({ queryKey: BLOG_QUERY_ROOT });
      invalidateWorkspaceContent();
      return;
    case 'workspace':
      void cache.invalidateQueries({ queryKey: agentSkillsQueryKey });
      void cache.invalidateQueries({ queryKey: queryKeys.settings });
      void cache.invalidateQueries({ queryKey: queryKeys.personalAgent.root });
      triggerAccountPreferencesRefresh();
      return;
  }
}
