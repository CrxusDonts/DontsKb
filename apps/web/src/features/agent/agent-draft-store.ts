import Dexie, { type Table } from 'dexie';
import type { AgentDraft } from './agent-provider';

export interface AgentDraftOwner {
  apiOrigin: string;
  userId: string;
  workspaceId: string;
}
export interface AgentDraftState {
  conversationId: string | null;
  drafts: Record<string, AgentDraft>;
}
export interface StoredAgentDraft {
  scope: string;
  schemaVersion: number;
  revision: string;
  state: AgentDraftState;
}
class AgentDraftDatabase extends Dexie {
  sessions!: Table<StoredAgentDraft, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ sessions: 'scope' });
  }
}
function supported(record: StoredAgentDraft | undefined) {
  if (record && record.schemaVersion !== 1)
    throw new Error(`Agent 本机草稿版本 ${record.schemaVersion} 暂不支持，原始草稿已保留，请更新应用。`);
}
/** Never persist live preparation flags or File bytes; uploaded asset references are ordinary contexts. */
export function durableAgentState(state: AgentDraftState): AgentDraftState {
  return {
    conversationId: state.conversationId,
    drafts: Object.fromEntries(
      Object.entries(state.drafts).map(([key, draft]) => {
        const { selectionOperationId, ...durable } = draft;
        return [
          key,
          structuredClone({
            ...durable,
            ...(draft.selectionPreparing
              ? { selectionPreparing: false, selectionError: '选区同步尚未完成，请重新选择后再修改。' }
              : {}),
          }),
        ];
      }),
    ),
  };
}
export class AgentDraftStore {
  private readonly database: AgentDraftDatabase;
  private readonly scope: string;
  constructor(owner: AgentDraftOwner, name = 'dontskb-agent-drafts') {
    if (!owner.apiOrigin || !owner.userId || !owner.workspaceId) throw new Error('Agent 草稿缺少账号归属。');
    this.scope = JSON.stringify([owner.apiOrigin, owner.userId, owner.workspaceId]);
    this.database = new AgentDraftDatabase(name);
  }
  close() {
    this.database.close();
  }
  async get(): Promise<StoredAgentDraft | undefined> {
    const record = await this.database.sessions.get(this.scope);
    supported(record);
    return record;
  }
  put(state: AgentDraftState, expectedRevision: string | null): Promise<StoredAgentDraft> {
    const snapshot = durableAgentState(state);
    return this.database.transaction('rw', this.database.sessions, async () => {
      const current = await this.database.sessions.get(this.scope);
      supported(current);
      if ((current?.revision ?? null) !== expectedRevision)
        throw new Error('另一个窗口已保存较新的 Agent 草稿，本次输入尚未保存，请重新打开后核实。');
      const next = { scope: this.scope, schemaVersion: 1, revision: crypto.randomUUID(), state: snapshot };
      await this.database.sessions.put(next);
      return next;
    });
  }
}
