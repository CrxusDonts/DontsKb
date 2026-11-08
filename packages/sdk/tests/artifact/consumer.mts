import { createJavaClient, type JavaIdentity, type JavaSchemas } from '../../dist/java.js';

const java = createJavaClient({ baseUrl: 'https://java.example' });
const javaIdentity: Promise<JavaIdentity> = java.auth.me();
const native: JavaSchemas['DocumentContent'] = { schemaVersion: 4, editor: { type: 'doc', content: [] } };
void javaIdentity;
void java.documents.save('doc', { baseRevision: 1, content: native });
const javaPlan: JavaSchemas['ContentEditPlan'] = {
  operationId: '00000000-0000-4000-8000-000000000001',
  baseRevision: 1,
  operations: [{ type: 'replace_text', blockId: 'p', text: 'old', replacement: 'new' }],
};
void java.content.read('doc', { view: 'outline', limit: 256 });
void java.content.block('doc', 'p');
void java.edits.preview('doc', javaPlan);
void java.edits.commit('doc', { plan: javaPlan, digest: 'a'.repeat(64) });
