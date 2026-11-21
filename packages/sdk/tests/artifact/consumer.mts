import {
  type ApiSchemas,
  type CaptureCard,
  type CaptureCreateResult,
  type CaptureDetail,
  type CaptureInput,
  type CaptureListPage,
  type CaptureListQuery,
  type CapturePatchInput,
  type CapturePromoteInput,
  type CapturePromoteResult,
  type CaptureReceipt,
  type CaptureStats,
  type CaptureTagList,
  type ClientSnapshotInput,
  createClient,
  type Identity,
} from '../../dist/index.js';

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

const snapshot: ClientSnapshotInput = {
  title: 'Example',
  author: 'Alice',
  coverImageUrl: 'https://java.example/cover.png',
  readableMarkdown: '# Title',
};
const captureInput: CaptureInput = {
  clientOperationId: '00000000-0000-4000-8000-000000000002',
  sourceUrl: 'https://java.example/article',
  title: 'Custom title',
  entry: 'Initial note',
  tags: ['reading'],
  clientSnapshot: snapshot,
};
const created: Promise<CaptureCreateResult> = client.captures.create(captureInput);
const receipt: Promise<CaptureReceipt> = created;
const listQuery: CaptureListQuery = {
  view: 'random',
  kind: 'link',
  tag: 'reading',
  q: 'Title',
  cursor: 'c',
  limit: 20,
};
const signal = new AbortController().signal;
const listed: Promise<CaptureListPage> = client.captures.list(listQuery, { signal });
const cardCheck: Promise<CaptureCard | undefined> = listed.then(page => page.items[0]);
const detail: Promise<CaptureDetail> = client.captures.get('cap-1', { signal });
const patchInput: CapturePatchInput = { pinned: true, archived: false, clearTitle: true, baseRevision: 1 };
const patched: Promise<CaptureDetail> = client.captures.patch('cap-1', patchInput);
const tagged: Promise<CaptureDetail> = client.captures.addTag('cap-1', 'ai');
const untagged: Promise<CaptureDetail> = client.captures.removeTag('cap-1', 'ai');
const addedEntry: Promise<CaptureDetail> = client.captures.addEntry('cap-1', 'Follow up');
const updatedEntry: Promise<CaptureDetail> = client.captures.updateEntry('cap-1', 'entry-1', 'Edited');
const deletedEntry: Promise<CaptureDetail> = client.captures.deleteEntry('cap-1', 'entry-1');
const trashed: Promise<CaptureDetail> = client.captures.trash('cap-1');
const restored: Promise<CaptureDetail> = client.captures.restore('cap-1');
const deletedPermanently: Promise<null> = client.captures.deletePermanently('cap-1');
const refreshed: Promise<CaptureDetail> = client.captures.refreshSnapshot('cap-1');
const reEnriched: Promise<CaptureDetail> = client.captures.reEnrich('cap-1');
const promoteInput: CapturePromoteInput = { title: 'Promoted Doc', position: 0 };
const promoted: Promise<CapturePromoteResult> = client.captures.promoteToDocument('cap-1', promoteInput);
const tagList: Promise<CaptureTagList> = client.captures.listTags();
const stats: Promise<CaptureStats> = client.captures.stats();
void [
  receipt,
  cardCheck,
  detail,
  patched,
  tagged,
  untagged,
  addedEntry,
  updatedEntry,
  deletedEntry,
  trashed,
  restored,
  deletedPermanently,
  refreshed,
  reEnriched,
  promoted,
  tagList,
  stats,
];
