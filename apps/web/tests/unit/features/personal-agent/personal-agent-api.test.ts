import { createBackendClient } from '@dontskb/api-client';
import { expect, it, vi } from 'vitest';
import { createPersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';
it('always submits auto with the explicitly attached identities', async () => {
  const POST = vi.fn().mockResolvedValue({ response: { ok: true }, data: { code: 'success', desc: '', data: {} } });
  const api = createPersonalAgentApi(
    { POST } as unknown as ReturnType<typeof createBackendClient>,
    fetch,
    'http://local',
  );
  await api.submit('c', 'operation', '修改文章', ['doc'], ['capture']);
  expect(POST).toHaveBeenCalledWith('/api/v1/agent/conversations/{id}/tasks', {
    params: { path: { id: 'c' } },
    body: {
      operationId: 'operation',
      goal: '修改文章',
      kind: 'auto',
      contextDocumentIds: ['doc'],
      contextCaptureIds: ['capture'],
    },
  });
});
