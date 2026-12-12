import type { ApiSchemas, ClientTransport, RequestSettings } from './client.js';
import { SdkError } from './errors.js';
import { unknownEditOutcome } from './write-outcomes.js';

type Plan = ApiSchemas['ContentEditPlan'];
type Preview = ApiSchemas['ContentEditPreview'];
type Receipt = ApiSchemas['ContentEditResult'];

const digest = /^[a-f0-9]{64}$/;
const maxBlockIds = 200;

function validChanges({ changedBlockCount: count, changedBlockIds: ids, truncated }: Preview | Receipt): boolean {
  const expectedTruncation = count > maxBlockIds;
  return (
    Number.isSafeInteger(count) &&
    count >= 0 &&
    count <= 100_000 &&
    Array.isArray(ids) &&
    ids.length === Math.min(count, maxBlockIds) &&
    ids.every(key => typeof key === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(key)) &&
    new Set(ids).size === ids.length &&
    truncated === expectedTruncation
  );
}

/** 预览和回执都要能定位到同一操作，变化清单可能只返回前 200 项。 */
function matchesPlan(id: string, plan: Plan, value: Preview | Receipt): boolean {
  return (
    value != null &&
    value.documentId === id &&
    value.operationId === plan.operationId &&
    value.baseRevision === plan.baseRevision &&
    Number.isSafeInteger(value.baseRevision) &&
    value.baseRevision > 0 &&
    typeof value.resultHash === 'string' &&
    digest.test(value.resultHash) &&
    validChanges(value)
  );
}

function matchesPreview(id: string, plan: Plan, preview: Preview): boolean {
  return (
    matchesPlan(id, plan, preview) &&
    typeof preview.title === 'string' &&
    Array.isArray(preview.warnings) &&
    typeof preview.digest === 'string' &&
    digest.test(preview.digest)
  );
}

export function createEditClient(call: ClientTransport['call']) {
  return {
    async preview(id: string, input: Plan) {
      const plan = structuredClone(input);
      const preview = await call(client =>
        client.POST('/api/v1/documents/{id}/edits/preview', { params: { path: { id } }, body: plan }),
      );
      if (!matchesPreview(id, plan, preview)) throw new SdkError('transport', '服务器预览与编辑计划不一致。');
      return preview;
    },
    async commit(id: string, input: { plan: Plan; preview: Preview }, settings: RequestSettings = {}) {
      // 只冻结提交需要的两个对象。绝不发送 prepared 的本地绑定信息。
      const { plan, preview } = structuredClone({ plan: input.plan, preview: input.preview });
      if (!matchesPreview(id, plan, preview)) throw new SdkError('invalid_input', '编辑计划与预览不一致。');
      const receipt = await call(client =>
        client.POST('/api/v1/documents/{id}/edits/commit', {
          params: { path: { id } },
          body: { plan, digest: preview.digest },
          ...(settings.signal ? { signal: settings.signal } : {}),
        }),
      );
      if (
        !matchesPlan(id, plan, receipt) ||
        !Number.isSafeInteger(receipt.revision) ||
        receipt.revision !== plan.baseRevision + 1 ||
        typeof receipt.replayed !== 'boolean' ||
        receipt.resultHash !== preview.resultHash ||
        receipt.changedBlockCount !== preview.changedBlockCount ||
        !receipt.changedBlockIds.every((key, index) => key === preview.changedBlockIds[index])
      ) {
        throw unknownEditOutcome();
      }
      return receipt;
    },
  };
}
