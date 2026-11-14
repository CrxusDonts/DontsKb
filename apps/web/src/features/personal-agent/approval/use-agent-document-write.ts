import { backendData } from '@dontskb/api-client';
import { useEffect, useState } from 'react';
import { personalAgentEnabled } from '../../../app/capabilities';
import { useBackendClient } from '../../../app/providers';
import { getPlatform } from '../../../platform/runtime';
import { useAccountId } from '../../auth/account-scope';
import type { ConfirmedExternalWrite } from '../../documents/editing/use-document-editing-session';
import { agentWriteEvent, publishAgentWrite, readAgentWrite } from './write-recovery';
export function useAgentDocumentWrite(documentId: string): ConfirmedExternalWrite | null {
  const owner = useAccountId();
  const origin = getPlatform().apiOrigin;
  const backend = useBackendClient();
  const [write, setWrite] = useState<ConfirmedExternalWrite | null>(null);
  useEffect(() => {
    function read() {
      if (!owner || !personalAgentEnabled()) {
        setWrite(null);
        return;
      }
      try {
        setWrite(readAgentWrite(origin, owner, documentId));
      } catch {
        setWrite({ operationId: 'unreadable', status: 'pending' });
      }
    }
    read();
    window.addEventListener(agentWriteEvent, read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener(agentWriteEvent, read);
      window.removeEventListener('storage', read);
    };
  }, [owner, origin, documentId]);
  useEffect(() => {
    if (!owner || write?.status !== 'pending' || write.operationId === 'unreadable') return;
    let active = true;
    async function verify() {
      try {
        const detail = backendData(
          await backend.GET('/api/v1/agent/proposals/{id}', { params: { path: { id: write!.operationId } } }),
        );
        if (active && detail.proposal.status !== 'pending')
          publishAgentWrite(origin, owner!, documentId, {
            operationId: detail.proposal.id,
            status: detail.proposal.status === 'applied' ? 'applied' : 'finished',
          });
      } catch {
        /* Unknown writes remain protected until authoritative recovery. */
      }
    }
    void verify();
    const timer = setInterval(() => void verify(), 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [backend, owner, origin, documentId, write]);
  return write;
}
