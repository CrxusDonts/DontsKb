import { createDontsKbClient, type PreparedChange, type SessionStore } from '../../dist/index.js';
const client = createDontsKbClient({ baseUrl: 'https://example.test' });
const identity: Promise<{ userId: string; workspaceId: string }> = client.auth.me();
const consume = (prepared: PreparedChange, store: SessionStore) => {
  void store;
  return client.changes.resume(prepared);
};
void identity;
void consume;
