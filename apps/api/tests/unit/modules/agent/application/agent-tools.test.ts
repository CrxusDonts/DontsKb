import { randomUUID } from 'node:crypto';
import {
  applyContentOperations,
  type ContentOperation,
  createEmptyDocument,
  type EditorDocument,
  parseEditorDocument,
} from '@dontskb/editor';
import type { ActorContext } from '@dontskb/shared';
import { expect, it, vi } from 'vitest';
import { describeToolFailure } from '../../../../../src/modules/agent/application/agent-tool-failure';
import { createAgentTools } from '../../../../../src/modules/agent/application/agent-tools';
import type { AgentProposal, AgentRun, AgentState } from '../../../../../src/modules/agent/domain/agent-state';

const documentId = randomUUID();
const paragraph = (text: string) =>
  parseEditorDocument({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'intro' }, content: [{ type: 'text', text }] }],
  });
const harness = (
  options: {
    revision?: number;
    content?: EditorDocument;
    proposals?: AgentProposal[];
    refinementProposalId?: string;
    pageOperations?: boolean;
    interaction?: AgentRun['interaction'];
  } = {},
) => {
  const revision = options.revision ?? 1;
  const content = options.content ?? createEmptyDocument('intro');
  const run = {
    id: randomUUID(),
    taskId: randomUUID(),
    networkEnabled: false,
    ...(options.interaction ? { interaction: options.interaction } : {}),
  } as AgentRun;
  const now = new Date().toISOString();
  const state: AgentState = {
    schemaVersion: 1,
    conversation: { id: 'conversation', title: 'test', archived: false, createdAt: now, updatedAt: now },
    messages: [],
    sequence: 0,
    proposals: options.proposals ?? [],
    runs: [run],
    artifacts: [],
    tasks: [
      {
        id: run.taskId,
        runId: run.id,
        requestMessageId: randomUUID(),
        goal: '测试目标',
        goalRevision: 1,
        delivery: 'answer',
        structured: false,
        criteria: ['保留用户范围'],
        progress: [],
        status: 'active',
        modelRequests: 0,
        toolCalls: 0,
        repairCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  const change = vi.fn(async (..._args: unknown[]) => ({ document: { title: '标题', content }, preview: true }));
  const deps = {
    store: {
      readControl: async () => state,
      mutateControl: async (
        _actor: unknown,
        _id: unknown,
        fn: (current: AgentState, emit: (...args: unknown[]) => void) => unknown,
      ) => fn(state, () => {}),
      readTaskArtifact: async (
        _actor: unknown,
        _id: unknown,
        taskId: string,
        artifactId: string,
        artifactRevision: number,
      ) =>
        state.artifacts.find(
          item => item.taskId === taskId && item.id === artifactId && item.revision === artifactRevision,
        ),
      appendTaskArtifact: async (
        _actor: unknown,
        _id: unknown,
        _run: AgentRun,
        artifact: { id: string; taskId: string; kind: 'evidence' | 'note' | 'draft'; title: string; content: string },
      ) => {
        const artifactRevision =
          Math.max(0, ...state.artifacts.filter(item => item.id === artifact.id).map(item => item.revision)) + 1;
        const value = {
          ...artifact,
          revision: artifactRevision,
          size: artifact.content.length,
          createdAt: new Date().toISOString(),
        };
        state.artifacts.push(value);
        return value;
      },
      emitRunEvent: async () => {},
    },
    documents: { get: async () => ({ id: documentId, title: '标题', revision, content }) },
    changes: { change },
    pageOperations: options.pageOperations
      ? { preview: async () => ({ treeFingerprint: 'fingerprint' }), apply: async () => ({}) }
      : undefined,
    check: async () => {},
    assertLease: () => {},
  } as unknown as Parameters<typeof createAgentTools>[0];
  const tools = createAgentTools(
    deps,
    {} as ActorContext,
    'conversation',
    run,
    new AbortController().signal,
    false,
    [],
    options.refinementProposalId,
  );
  const request = () => change.mock.calls[0]?.[2] as { baseRevision: number; operations: ContentOperation[] };
  const attempt = async (name: string, args: Record<string, unknown>, invocationId?: string) => {
    try {
      return {
        result: (await tools
          .find(tool => tool.name === name)!
          .execute(args, invocationId ? { invocationId } : undefined)) as Record<string, unknown>,
      };
    } catch (error) {
      return { failure: describeToolFailure(error) };
    }
  };
  return { state, run, change, request, attempt, tools };
};
const contentProposal = (overrides: Partial<AgentProposal> = {}): AgentProposal => ({
  id: randomUUID(),
  runId: randomUUID(),
  documentId,
  baseRevision: 1,
  digest: 'digest',
  summary: 'first',
  status: 'rejected',
  expiresAt: '2099-01-01T00:00:00Z',
  request: {
    baseRevision: 1,
    idempotencyKey: randomUUID(),
    operations: [{ type: 'replaceBlockContent', blockId: 'intro', content: [{ type: 'text', text: '第一版' }] }],
  },
  preview: { document: { title: '标题', content: paragraph('第一版') } },
  ...overrides,
});

it('prepares prose, a GFM table and Mermaid from one markdown batch', async () => {
  const { attempt, change, request } = harness({ revision: 3 });
  const { result } = await attempt('prepare_change', {
    documentId,
    baseRevision: 3,
    summary: '补全索引文章',
    edits: [
      { type: 'replace', blockId: 'intro', markdown: '# 最左前缀原则\n\n联合索引按定义顺序匹配查询条件。' },
      {
        type: 'insert',
        afterBlockId: 'intro',
        markdown: '| 查询条件 | 是否命中 |\n| --- | --- |\n| a = 1 AND b = 2 | 命中 |',
      },
      { type: 'insert', at: 'end', markdown: '```mermaid\nflowchart LR\n  A --> B\n```' },
    ],
  });
  expect(result).toMatchObject({ status: 'pending', baseRevision: 3, documentRevision: 3 });
  expect(change.mock.calls[0]?.[3]).toBe(true);
  const { content } = applyContentOperations(createEmptyDocument('intro'), request().operations);
  expect(content.content!.map(block => block.type)).toEqual(['heading', 'paragraph', 'table', 'codeBlock']);
});

it('prepares a single-block delete when the model uses blockId', async () => {
  const content = parseEditorDocument({
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { blockId: 'intro' }, content: [{ type: 'text', text: '保留' }] },
      { type: 'paragraph', attrs: { blockId: 'obsolete' }, content: [{ type: 'text', text: '删除' }] },
    ],
  });
  const { attempt, request } = harness({ content });

  const { result, failure } = await attempt('prepare_change', {
    documentId,
    baseRevision: 1,
    summary: '删除多余段落',
    edits: [{ type: 'delete', blockId: 'obsolete' }],
  });

  expect(failure).toBeUndefined();
  expect(result).toMatchObject({ status: 'pending' });
  expect(request().operations).toEqual([{ type: 'deleteBlocks', blockIds: ['obsolete'] }]);
});

it('reports the authoritative revision pair and writes nothing on a stale declaration', async () => {
  const { attempt, change } = harness({ revision: 5 });
  const { failure } = await attempt('prepare_change', {
    documentId,
    baseRevision: 4,
    summary: '摘要',
    edits: [{ type: 'insert', at: 'end', markdown: '新段落' }],
  });
  expect(failure).toMatchObject({ code: 'revision_conflict', retryable: true, detail: { expected: 5, provided: 4 } });
  expect(change).not.toHaveBeenCalled();
});

it('combines the bound proposal itself and rejects model-constructed flow state', async () => {
  const proposal = contentProposal();
  const original = structuredClone(proposal);
  const { attempt, change, request, state } = harness({
    proposals: [proposal],
    refinementProposalId: proposal.id,
    content: paragraph('最初内容'),
  });
  const { result } = await attempt('prepare_change', {
    documentId,
    baseRevision: 1,
    summary: 'second',
    edits: [{ type: 'replace', blockId: 'intro', markdown: '第二版' }],
  });
  expect(result).toMatchObject({ status: 'pending', baseRevision: 1 });
  expect(request().operations).toEqual([
    ...(proposal.request as { operations: ContentOperation[] }).operations,
    { type: 'replaceBlockContent', blockId: 'intro', content: [{ type: 'text', text: '第二版' }] },
  ]);
  expect(state.proposals[1]).toMatchObject({
    status: 'pending',
    preview: { previousProposalId: proposal.id, previous: { title: '标题' } },
  });
  expect(proposal).toEqual(original);
  expect(
    (
      await attempt('prepare_change', {
        documentId,
        baseRevision: 1,
        baseProposalId: randomUUID(),
        summary: '摘要',
        edits: [{ type: 'insert', at: 'end', markdown: '追加' }],
      })
    ).failure,
  ).toMatchObject({ code: 'invalid_arguments', detail: { issues: [{ path: ['baseProposalId'] }] } });
  expect(
    (await attempt('prepare_change', { documentId, baseRevision: 1, summary: '摘要', requestJson: '{}' })).failure,
  ).toMatchObject({ code: 'invalid_arguments' });
  expect(change).toHaveBeenCalledTimes(1);
});

it('starts from the saved article once the bound proposal is no longer refinable', async () => {
  const applied = contentProposal({ status: 'applied' });
  const { attempt, change, request } = harness({
    proposals: [applied],
    refinementProposalId: applied.id,
    revision: 2,
    content: paragraph('第一版'),
  });
  const { result } = await attempt('prepare_change', {
    documentId,
    baseRevision: 2,
    summary: '继续',
    edits: [{ type: 'replace_text', blockId: 'intro', find: '第一版', replace: '第二版' }],
  });
  expect(result).toMatchObject({
    status: 'pending',
    baseRevision: 2,
    documentRevision: 2,
    refinementBase: { proposalId: applied.id, status: 'applied', refinable: false },
  });
  expect(request().operations).toEqual([
    { type: 'replaceBlockContent', blockId: 'intro', content: [{ type: 'text', text: '第二版' }] },
  ]);
  expect(change).toHaveBeenCalledTimes(1);
});

it('refuses to treat a page proposal as a content refinement base', async () => {
  const page = contentProposal({ status: 'pending', action: 'create' });
  const { attempt, change } = harness({ proposals: [page], refinementProposalId: page.id });
  const { failure } = await attempt('prepare_change', {
    documentId,
    baseRevision: 1,
    summary: '继续',
    edits: [{ type: 'insert', at: 'end', markdown: '追加' }],
  });
  expect(failure).toMatchObject({
    code: 'proposal_state_conflict',
    retryable: false,
    detail: { proposalState: { proposalId: page.id, action: 'create' } },
  });
  expect(change).not.toHaveBeenCalled();
});

it('prepares page lifecycle proposals from markdown instead of a raw document tree', async () => {
  const { attempt, state } = harness({ pageOperations: true });
  const { result } = await attempt('prepare_page_operation', {
    action: 'create',
    title: '新文章',
    markdown: '# 标题\n\n正文',
    summary: '创建页面',
  });
  expect(result).toMatchObject({ action: 'create', status: 'pending' });
  const created = (state.proposals.at(-1)!.request as { pageRequest: { documentId: string; content: EditorDocument } })
    .pageRequest;
  expect(created.documentId).toBeTruthy();
  expect(created.content.content!.map(block => block.type)).toEqual(['heading', 'paragraph']);
  expect(
    (await attempt('prepare_page_operation', { action: 'trash', documentId, baseRevision: 2, summary: '移入回收站' }))
      .result,
  ).toMatchObject({ action: 'trash', status: 'pending' });
  expect(
    (await attempt('prepare_page_operation', { action: 'create', title: '缺正文', summary: '创建页面' })).failure,
  ).toMatchObject({ code: 'invalid_arguments' });
  expect(
    (
      await attempt('prepare_page_operation', {
        action: 'create',
        title: '重复正文',
        markdown: 'Markdown',
        blocks: [{ type: 'paragraph' }],
        summary: '创建页面',
      })
    ).failure,
  ).toMatchObject({
    code: 'invalid_arguments',
    detail: { issues: [{ path: ['markdown'], message: expect.stringContaining('exactly one') }] },
  });
});

it('still serves proposal snapshots only from this conversation', async () => {
  const proposal = contentProposal({ status: 'pending' });
  const { attempt } = harness({ proposals: [proposal], refinementProposalId: proposal.id });
  expect((await attempt('read_proposal', { proposalId: randomUUID() })).failure).toMatchObject({ code: 'not_found' });
  expect((await attempt('read_proposal', { proposalId: proposal.id })).result).toMatchObject({
    proposalId: proposal.id,
    source: 'unapplied-proposal',
  });
});

it('keeps task scope monotonic and makes proposal creation idempotent by Harness invocation', async () => {
  const { attempt, state } = harness();
  await attempt('define_task', { delivery: 'applied_change', criteria: ['写入后核验'], progress: [] });
  await attempt('define_task', { delivery: 'answer', criteria: ['给出说明'], progress: [] });
  expect(state.tasks[0]).toMatchObject({
    delivery: 'applied_change',
    criteria: ['保留用户范围', '写入后核验', '给出说明'],
  });
  const args = {
    documentId,
    baseRevision: 1,
    summary: '修改',
    edits: [{ type: 'insert', at: 'end', markdown: '新增' }],
  };
  const first = await attempt('prepare_change', args, 'stable-invocation');
  const replay = await attempt('prepare_change', args, 'stable-invocation');
  expect(replay.result?.proposalId).toBe(first.result?.proposalId);
  expect(state.proposals).toHaveLength(1);
});

it('publishes the real task enums and progress item fields to the model', () => {
  const { tools } = harness();
  expect(tools.find(tool => tool.name === 'define_task')).toMatchObject({
    properties: {
      delivery: { enum: ['answer', 'proposal', 'applied_change'] },
      progress: {
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'label'],
          properties: {
            id: { type: 'string' },
            label: { type: 'string' },
            status: { enum: ['pending', 'in_progress', 'completed', 'blocked'] },
          },
        },
      },
    },
  });
  expect(tools.find(tool => tool.name === 'update_task_progress')).toMatchObject({
    properties: {
      items: {
        items: {
          additionalProperties: false,
          required: ['id', 'label', 'status'],
          properties: { detail: { type: 'string' } },
        },
      },
    },
  });
  expect(tools.find(tool => tool.name === 'save_task_artifact')).toMatchObject({
    properties: { kind: { enum: ['evidence', 'note', 'draft'] } },
  });
});

it('returns exact task criteria and revisions when result submission needs repair', async () => {
  const { attempt } = harness();
  expect(
    (
      await attempt('submit_task_result', {
        goalRevision: 9,
        summary: '完成',
        satisfiedCriteria: [],
        unmetCriteria: [],
      })
    ).failure,
  ).toMatchObject({
    code: 'revision_conflict',
    detail: { expected: 1, provided: 9 },
  });
  expect(
    (
      await attempt('submit_task_result', {
        goalRevision: 1,
        summary: '完成',
        satisfiedCriteria: [],
        unmetCriteria: [],
      })
    ).failure,
  ).toMatchObject({
    code: 'invalid_arguments',
    detail: {
      reason: 'criteria_incomplete',
      missingCriteria: ['保留用户范围'],
      currentCriteria: ['保留用户范围'],
    },
  });
});

it('appends and reads exact artifact revisions on demand', async () => {
  const { attempt, state } = harness();
  const first = await attempt(
    'save_task_artifact',
    { kind: 'note', title: '笔记', content: '第一版' },
    'artifact-invocation',
  );
  const replay = await attempt(
    'save_task_artifact',
    { kind: 'note', title: '笔记', content: '第一版' },
    'artifact-invocation',
  );
  const artifactId = String(first.result?.artifactId);
  expect(replay.result).toMatchObject({ artifactId, revision: 1 });
  expect(state.artifacts).toHaveLength(1);
  await attempt('save_task_artifact', { artifactId, kind: 'note', title: '笔记', content: '第二版' });
  expect((await attempt('read_task_artifact', { artifactId, revision: 1 })).result).toMatchObject({
    content: '第一版',
  });
  expect((await attempt('read_task_artifact', { artifactId, revision: 2 })).result).toMatchObject({
    content: '第二版',
  });
});

it('filters ask/research write tools and restricts explicit document edits at execution', async () => {
  for (const mode of ['ask', 'research', 'auto'] as const) {
    const { tools } = harness({ pageOperations: true, interaction: { mode } });
    expect(
      tools.some(tool => ['prepare_change', 'prepare_page_operation', 'prepare_selection_change'].includes(tool.name)),
    ).toBe(false);
    expect(tools.some(tool => tool.name === 'ask_user')).toBe(true);
  }
  const { attempt, change } = harness({ interaction: { mode: 'edit', documentId, baseRevision: 1 } });
  const outcome = await attempt('prepare_change', {
    documentId: randomUUID(),
    baseRevision: 1,
    summary: '越界',
    title: '坏标题',
  });
  expect(outcome.failure).toMatchObject({ code: 'invalid_arguments', detail: { reason: 'edit_target_outside_scope' } });
  expect(change).not.toHaveBeenCalled();
});
it.each(['edit', 'auto'] as const)(
  'prepares only bound %s selection text and records the new range for length-changing refinement',
  async mode => {
    const source = paragraph('前文 重复 重复 后文');
    const selectionRanges = [{ blockId: 'intro', from: 6, to: 8, selectedText: '重复' }];
    const interaction = { mode, documentId, baseRevision: 1, selectionRanges };
    const first = harness({ content: source, interaction });
    expect(first.tools.some(tool => tool.name === 'prepare_change')).toBe(false);
    expect(
      await first.attempt('prepare_selection_change', {
        summary: '精简',
        replacements: [{ blockId: 'intro', text: '新' }],
      }),
    ).toMatchObject({ result: { status: 'pending' } });
    const proposal = first.state.proposals[0]!;
    const nextContent = applyContentOperations(source, first.request().operations).content;
    proposal.preview = {
      document: { title: '标题', content: nextContent },
      selectionRanges: [{ blockId: 'intro', from: 6, to: 7, selectedText: '新' }],
    };
    const second = harness({ content: source, interaction, proposals: [proposal], refinementProposalId: proposal.id });
    expect(
      await second.attempt('prepare_selection_change', {
        summary: '再调整',
        replacements: [{ blockId: 'intro', text: '另一表达' }],
      }),
    ).toMatchObject({ result: { status: 'pending' } });
    expect(
      applyContentOperations(source, second.request().operations)
        .content.content![0]!.content!.map(node => node.text)
        .join(''),
    ).toBe('前文 重复 另一表达 后文');
  },
);
it('asks a persisted structured question instead of marking the request complete', async () => {
  const { attempt, state } = harness({ interaction: { mode: 'ask' } });
  const result = await attempt(
    'ask_user',
    { prompt: '需要哪一种？', options: [{ id: 'short', label: '精简' }] },
    'question-1',
  );
  expect(result.result).toMatchObject({ status: 'waiting_input' });
  expect(state.tasks[0]).toMatchObject({
    status: 'waiting_input',
    question: { prompt: '需要哪一种？', options: [{ id: 'short', label: '精简' }] },
  });
  expect(await attempt('ask_user', { prompt: '悄悄换问题' }, 'question-2')).toMatchObject({
    failure: { code: 'invalid_arguments', detail: { reason: 'task_waiting_for_user_reply' } },
  });
  expect(await attempt('define_task', { delivery: 'answer', criteria: ['新条件'], progress: [] })).toMatchObject({
    failure: { code: 'invalid_arguments', detail: { reason: 'task_waiting_for_user_reply' } },
  });
});

it.each(['edit', 'auto'] as const)(
  'records a real frozen-revision conflict for %s and prevents in-task retries or clarification',
  async mode => {
    const { attempt, state, change } = harness({
      revision: 2,
      interaction: { mode, documentId, baseRevision: 1 },
    });
    const failure = await attempt('prepare_change', { documentId, baseRevision: 2, title: '改名', summary: '改名' });
    expect(failure).toMatchObject({
      failure: { code: 'revision_conflict', retryable: false, detail: { needsNewInteraction: true } },
    });
    expect(state.tasks[0]).toMatchObject({
      status: 'blocked',
      check: {
        status: 'incomplete',
        blocker: {
          code: 'revision_conflict',
          expectedRevision: 2,
          baselineRevision: 1,
          documentId,
          needsNewInteraction: true,
        },
      },
    });
    expect(await attempt('ask_user', { prompt: '是否使用新版本？' })).toMatchObject({
      failure: { retryable: false, detail: { needsNewInteraction: true } },
    });
    expect(
      await attempt('submit_task_result', {
        goalRevision: 1,
        summary: '假成功',
        satisfiedCriteria: ['保留用户范围'],
        unmetCriteria: [],
      }),
    ).toMatchObject({ failure: { retryable: false } });
    expect(change).not.toHaveBeenCalled();
  },
);

it('auto starts as an answer, promotes requested proposals, and retains target and revision guards', async () => {
  const { attempt, state, change, tools } = harness({
    pageOperations: true,
    interaction: { mode: 'auto', documentId, baseRevision: 1 },
  });
  expect(state.tasks[0]).toMatchObject({ delivery: 'answer', structured: false });
  expect(tools.some(tool => tool.name === 'prepare_page_operation')).toBe(false);
  expect(await attempt('define_task', { delivery: 'proposal', criteria: ['按请求精简'], progress: [] })).toMatchObject({
    result: { delivery: 'proposal' },
  });
  expect(
    await attempt('prepare_change', { documentId: randomUUID(), baseRevision: 1, summary: '越界', title: '标题' }),
  ).toMatchObject({ failure: { code: 'invalid_arguments', detail: { reason: 'edit_target_outside_scope' } } });
  expect(
    await attempt('prepare_change', { documentId, baseRevision: 2, summary: '伪造修订', title: '标题' }),
  ).toMatchObject({ failure: { code: 'revision_conflict' } });
  expect(change).not.toHaveBeenCalled();
  expect(
    await attempt('prepare_change', { documentId, baseRevision: 1, summary: '按要求改名', title: '新标题' }),
  ).toMatchObject({ result: { status: 'pending' } });
});

it('auto cannot promote a read-only task or bypass another Run pending proposal', async () => {
  const readonly = harness({ interaction: { mode: 'auto' } });
  expect(
    await readonly.attempt('define_task', { delivery: 'proposal', criteria: ['改内容'], progress: [] }),
  ).toMatchObject({ failure: { code: 'invalid_arguments', detail: { reason: 'read_only_delivery' } } });
  const pending = contentProposal({ status: 'pending' });
  const bound = harness({ interaction: { mode: 'auto', documentId, baseRevision: 1 }, proposals: [pending] });
  expect(
    await bound.attempt('prepare_change', { documentId, baseRevision: 1, summary: '绕过待确认', title: '新标题' }),
  ).toMatchObject({ failure: { code: 'proposal_state_conflict', detail: { reason: 'pending_proposal' } } });
  expect(bound.change).not.toHaveBeenCalled();
  expect(bound.state.proposals).toEqual([pending]);
});

it('rechecks automatic edit capability at execution and pending proposal state inside the transaction', async () => {
  const args = { documentId, baseRevision: 1, summary: '改名', title: '新标题' };
  const revoked = harness({ interaction: { mode: 'auto', documentId, baseRevision: 1 } });
  revoked.run.interaction = { mode: 'auto' };
  expect(await revoked.attempt('prepare_change', args)).toMatchObject({
    failure: { code: 'invalid_arguments', detail: { reason: 'read_only_interaction' } },
  });
  expect(revoked.change).not.toHaveBeenCalled();
  const concurrent = harness({ interaction: { mode: 'auto', documentId, baseRevision: 1 } });
  const pending = contentProposal({ status: 'pending' });
  concurrent.change.mockImplementationOnce(async () => {
    concurrent.state.proposals.push(pending);
    return { document: { title: '标题', content: paragraph('原文') }, preview: true };
  });
  expect(await concurrent.attempt('prepare_change', args)).toMatchObject({
    failure: { code: 'proposal_state_conflict', detail: { reason: 'pending_proposal' } },
  });
  expect(concurrent.state.proposals).toEqual([pending]);
  const selection = harness({
    content: paragraph('前文 原文 后文'),
    interaction: {
      mode: 'auto',
      documentId,
      baseRevision: 1,
      selectionRanges: [{ blockId: 'intro', from: 3, to: 5, selectedText: '原文' }],
    },
  });
  expect(
    await selection.attempt('prepare_selection_change', {
      summary: '越界块',
      replacements: [{ blockId: 'other', text: '新' }],
    }),
  ).toMatchObject({ failure: { code: 'invalid_arguments' } });
  expect(selection.change).not.toHaveBeenCalled();
});

it('returns the current completion contract with an auto suggestion and requires each authoritative criterion', async () => {
  const { attempt, state } = harness({ interaction: { mode: 'auto', documentId, baseRevision: 1 } });
  await attempt('define_task', { delivery: 'proposal', criteria: ['仅按要求改名'], progress: [] });
  const prepared = await attempt('prepare_change', {
    documentId,
    baseRevision: 1,
    summary: '改名建议',
    title: '新标题',
  });
  expect(prepared.result).toMatchObject({
    completion: { goalRevision: 2, criteria: ['保留用户范围', '仅按要求改名'] },
  });
  const completion = prepared.result!.completion as { goalRevision: number; criteria: string[] };
  const duplicate = await attempt('submit_task_result', {
    goalRevision: completion.goalRevision,
    summary: '等待确认',
    satisfiedCriteria: [completion.criteria[0], completion.criteria[0]],
    unmetCriteria: [],
    proposalIds: [prepared.result!.proposalId],
  });
  expect(duplicate.failure).toMatchObject({
    code: 'invalid_arguments',
    detail: { reason: 'criteria_incomplete', missingCriteria: [completion.criteria[1]] },
    nextAction: expect.stringContaining('Do not paraphrase'),
  });
  expect(state.tasks[0]!.result).toBeUndefined();
  expect(
    await attempt('submit_task_result', {
      goalRevision: completion.goalRevision,
      summary: '等待确认',
      satisfiedCriteria: completion.criteria,
      unmetCriteria: [],
      proposalIds: [prepared.result!.proposalId],
    }),
  ).toMatchObject({ result: { status: 'submitted' } });
  expect(state.tasks[0]!.result?.satisfiedCriteria).toEqual(completion.criteria);
});
