import {
  type AssetMetadata,
  type CaptureDetail,
  type CaptureListQuery,
  type CaptureReceipt,
  type CreateCaptureInput,
  createDontsKbClient,
  type HtmlPresentation,
  htmlBlock,
  type PreparedChange,
  type SessionStore,
  type UpdateCaptureInput,
} from '../../dist/index.js';

const client = createDontsKbClient({ baseUrl: 'https://example.test' });
const identity: Promise<{ userId: string; workspaceId: string }> = client.auth.me();
const consume = (prepared: PreparedChange, store: SessionStore) => {
  void store;
  return client.changes.resume(prepared);
};
const consumeCaptures = (
  id: string,
  create: CreateCaptureInput,
  query: CaptureListQuery,
  update: UpdateCaptureInput,
): [Promise<CaptureReceipt>, Promise<CaptureDetail>, Promise<CaptureReceipt>] => [
  client.captures.create(create),
  client.captures.get(id),
  client.captures.update(id, update),
];
const captureLimit: CaptureListQuery['limit'] = 20;
void identity;
void consume;
void consumeCaptures;
void captureLimit;

const consumeHtml = (asset: AssetMetadata, presentation: HtmlPresentation) => htmlBlock({ asset, ...presentation });
void consumeHtml;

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
