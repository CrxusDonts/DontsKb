import {
  type CaptureDetail,
  type CaptureListQuery,
  type CaptureReceipt,
  type CreateCaptureInput,
  createDontsKbClient,
  htmlBlock,
  type HtmlPresentation,
  type AssetMetadata,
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
