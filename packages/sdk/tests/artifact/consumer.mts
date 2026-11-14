import { createClient, type Identity, type ApiSchemas } from '../../dist/index.js';

const client = createClient({ baseUrl: 'https://java.example' });
const identity: Promise<Identity> = client.auth.me();
const native: ApiSchemas['DocumentContent'] = { schemaVersion: 4, editor: { type: 'doc', content: [] } };
void identity;
void client.documents.save('doc', { baseRevision: 1, content: native });
const plan: ApiSchemas['ContentEditPlan'] = {
  operationId: '00000000-0000-4000-8000-000000000001',
  baseRevision: 1,
  operations: [{ type: 'replace_text', blockId: 'p', text: 'old', replacement: 'new' }],
};
void client.content.read('doc', { view: 'outline', limit: 256 });
void client.content.block('doc', 'p');
void client.edits.preview('doc', plan);
void client.edits.commit('doc', { plan: plan, digest: 'a'.repeat(64) });
