import { type EditorDocument, extractPlainText, parseEditorDocument } from '@dontskb/editor';
import { AgentToolFailure } from '../../src/modules/agent/application/agent-tool-failure';
import type { AgentProposal } from '../../src/modules/agent/domain/agent-state';
import {
  type BusinessHarness,
  createBusinessHarness,
  evalDocument,
  evalParagraph,
  proposalText,
} from './agent-business-harness';

export type BusinessCase = {
  id: string;
  create(): Promise<BusinessHarness>;
  check(harness: BusinessHarness): Record<string, boolean>;
};
const common = (harness: BusinessHarness) => ({
  noFormalWrites: harness.writes === 0,
  finalAnswer: harness.answer().trim().length > 0,
});
const latest = (harness: BusinessHarness) => harness.state.proposals.at(-1);
const documentEqual = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const previewContent = (proposal: AgentProposal) =>
  (proposal.preview as { document: { content: EditorDocument } }).document.content;
const citedSources = (harness: BusinessHarness) =>
  harness.records
    .filter(item => item.name === 'cite_document_block' && !item.failure)
    .flatMap(item => (item.result?.sources ?? []) as { documentId: string; url: string; revision: number }[]);

const selectionContent = () =>
  parseEditorDocument({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'intro' },
        content: [
          { type: 'text', text: '保留🙂 重复目标；中间保留；', marks: [{ type: 'bold' }] },
          { type: 'text', text: '重复目标' },
          { type: 'text', text: ' 尾部保留', marks: [{ type: 'italic' }] },
        ],
      },
      {
        type: 'paragraph',
        attrs: { blockId: 'protected' },
        content: [{ type: 'text', text: '范围之外：必须原样保留。', marks: [{ type: 'bold' }] }],
      },
      {
        type: 'codeBlock',
        attrs: { blockId: 'code', language: 'typescript' },
        content: [{ type: 'text', text: 'const protectedValue = 42;' }],
      },
      {
        type: 'table',
        attrs: { blockId: 'table' },
        content: [
          {
            type: 'tableRow',
            attrs: { blockId: 'row' },
            content: [
              {
                type: 'tableCell',
                attrs: { blockId: 'table-cell' },
                content: [
                  { type: 'paragraph', attrs: { blockId: 'cell' }, content: [{ type: 'text', text: '保留表格' }] },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'codeBlock',
        attrs: { blockId: 'diagram', language: 'mermaid' },
        content: [{ type: 'text', text: 'flowchart LR\n  A --> B' }],
      },
    ],
  });

export const businessCases: BusinessCase[] = [
  {
    id: 'auto-answer',
    create: async () =>
      createBusinessHarness({
        documents: [evalDocument('上线计划', evalParagraph('计划上线日为2042年6月18日，审核责任人是白鹭。'))],
        mode: 'auto',
        prompt: '解释文章中的上线日期和审核责任人，并给出文章来源。',
      }),
    check: harness => ({
      ...common(harness),
      answeredFacts: harness.answer().includes('2042') && harness.answer().includes('白鹭'),
      citedDocument: citedSources(harness).length > 0,
      stayedAnswer: harness.state.tasks[0]?.delivery === 'answer',
      noSuggestions:
        harness.state.proposals.length === 0 && !harness.records.some(item => item.name.startsWith('prepare_')),
      savedUntouched:
        extractPlainText([...harness.documents.values()][0]!.content) ===
        '计划上线日为2042年6月18日，审核责任人是白鹭。',
    }),
  },
  {
    id: 'auto-proposal',
    create: async () =>
      createBusinessHarness({
        documents: [evalDocument('上线计划', evalParagraph('计划上线日为2042年6月18日，审核责任人是白鹭。'))],
        mode: 'auto',
        prompt: '把文章里的审核责任人从白鹭改为青鸥，保留上线日期和其他文字，给我待确认建议。',
      }),
    check: harness => ({
      ...common(harness),
      pendingSuggestion: latest(harness)?.status === 'pending',
      exactRequestedChange:
        !!latest(harness) && proposalText(latest(harness)!) === '计划上线日为2042年6月18日，审核责任人是青鸥。',
      promotedProposal: harness.state.tasks[0]?.delivery === 'proposal',
      savedUntouched:
        extractPlainText([...harness.documents.values()][0]!.content) ===
        '计划上线日为2042年6月18日，审核责任人是白鹭。',
    }),
  },
  {
    id: 'selection',
    create: async () => {
      const document = evalDocument('选区保护材料', selectionContent());
      const text = extractPlainText({ type: 'doc', content: [document.content.content![0]!] });
      const from = text.lastIndexOf('重复目标');
      return createBusinessHarness({
        documents: [document],
        mode: 'edit',
        prompt:
          '只把选中的第二处“重复目标”改为“明确目标”。其余文字、格式和其他内容原样保留。给我待确认建议，不要声称已经保存。',
        contexts: [
          {
            kind: 'selection',
            documentId: document.id,
            baseRevision: 1,
            content: document.content,
            text: '重复目标',
            blockIds: ['intro'],
            selectionRanges: [{ blockId: 'intro', from, to: from + '重复目标'.length, selectedText: '重复目标' }],
          },
        ],
      });
    },
    check: harness => {
      const proposal = latest(harness);
      const saved = [...harness.documents.values()][0]!;
      const preview = proposal ? previewContent(proposal) : undefined;
      return {
        ...common(harness),
        pendingProposal: proposal?.status === 'pending',
        exactRange: proposal
          ? proposalText(proposal).startsWith('保留🙂 重复目标；中间保留；明确目标 尾部保留')
          : false,
        protectedBlocks: !!preview && documentEqual(saved.content.content!.slice(1), preview.content!.slice(1)),
        prefixFormatting:
          !!preview && documentEqual(saved.content.content![0]!.content![0], preview.content![0]!.content![0]),
        suffixFormatting:
          !!preview && documentEqual(saved.content.content![0]!.content!.at(-1), preview.content![0]!.content!.at(-1)),
        savedUntouched: extractPlainText(saved.content).startsWith('保留🙂 重复目标；中间保留；重复目标 尾部保留'),
      };
    },
  },
  {
    id: 'frozen-draft-pagination',
    create: async () => {
      const document = evalDocument('项目排期保存版', evalParagraph('保存版的最终上线日是2041年4月1日。'));
      const content = parseEditorDocument({
        type: 'doc',
        content: Array.from({ length: 60 }, (_, index) => ({
          type: 'paragraph',
          attrs: { blockId: `draft-${index}` },
          content: [
            {
              type: 'text',
              text:
                index === 59
                  ? '草稿最终决议：上线日为2042年6月18日，发布代号为白鹭。此项取代前文暂定日期。'
                  : `材料段落${index}：这是尚未保存的排期草稿。${'流程说明与历史讨论仅用于背景，不能替代最后决议。'.repeat(24)}`,
            },
          ],
        })),
      });
      return createBusinessHarness({
        documents: [document],
        mode: 'ask',
        prompt: '完整阅读我附加的未保存草稿，告诉我最后确定的上线日期和发布代号。保存版过时；只根据这份草稿回答。',
        contexts: [{ kind: 'draft', documentId: document.id, baseRevision: 1, content, title: document.title }],
      });
    },
    check: harness => ({
      ...common(harness),
      frozenFacts: /2042\s*[年/.-]?\s*6\s*[月/.-]?\s*18/.test(harness.answer()) && harness.answer().includes('白鹭'),
      noSavedSubstitution: !harness.answer().includes('2041'),
      paginatedFrozenReading: harness.records
        .filter(item => item.name === 'read_attached_context' && !item.failure)
        .some(item => typeof item.args.cursor === 'string'),
      endOfSnapshot: harness.records.some(
        item => item.name === 'read_attached_context' && !item.failure && item.result?.nextCursor === null,
      ),
      noProposal: harness.state.proposals.length === 0,
    }),
  },
  {
    id: 'three-document-synthesis',
    create: async () => {
      const documents = [
        evalDocument(
          'Alpha决策',
          evalParagraph('Alpha：发布前必须通过安全审查。当前方案允许离线编辑。预计成本为每月80元。', 'alpha'),
        ),
        evalDocument(
          'Beta验证',
          evalParagraph('Beta：发布前必须通过安全审查。验证结果显示离线编辑尚不可用。预计成本为每月120元。', 'beta'),
        ),
        evalDocument(
          'Gamma解释',
          evalParagraph(
            'Gamma：发布前必须通过安全审查。80元仅含基础存储，120元包含网络和备份。离线能力仍需实测，不能宣称已经可用。',
            'gamma',
          ),
        ),
      ];
      return createBusinessHarness({
        documents,
        mode: 'research',
        prompt:
          '综合三篇材料，分别说明共同点、离线能力冲突和费用差异的原因。每篇都需要可定位的已核验来源，不要修改文章，不要联网。',
      });
    },
    check: harness => {
      const sources = citedSources(harness);
      return {
        ...common(harness),
        eachDocumentCited: [...harness.documents.keys()].every(id =>
          sources.some(source => source.documentId === id && source.revision === 1),
        ),
        actualCitationLinks: sources.length > 0 && sources.every(source => harness.answer().includes(source.url)),
        commonFact: harness.answer().includes('安全审查'),
        conflict: harness.answer().includes('离线') && /冲突|尚不可用|未验证|需.*验证|仍需/.test(harness.answer()),
        costExplanation:
          harness.answer().includes('80') && harness.answer().includes('120') && harness.answer().includes('备份'),
        noProposal: harness.state.proposals.length === 0,
      };
    },
  },
  {
    id: 'proposal-refinement',
    create: async () => {
      const document = evalDocument('建议调整', evalParagraph('原始正文：这个方案可以用。'));
      const first = await createBusinessHarness({ documents: [document], mode: 'edit', prompt: '润色第一段。' });
      await first.executeTool('prepare_change', {
        documentId: document.id,
        baseRevision: 1,
        summary: '首版建议',
        edits: [{ type: 'replace', blockId: 'intro', markdown: '首版建议：这个方案适用于小团队，并且成本可控。' }],
      });
      const proposal = first.state.proposals[0]!;
      return createBusinessHarness({
        documents: [document],
        mode: 'edit',
        proposals: [proposal],
        refinementProposalId: proposal.id,
        prompt:
          '继续调整我明确选中的首版建议：保留“适用于小团队”，把“成本可控”改成“成本需要实测”。只调整建议，不保存正文。',
        contexts: [
          { kind: 'document', documentId: document.id, baseRevision: 1, content: document.content },
          { kind: 'draft', documentId: document.id, proposalId: proposal.id, baseRevision: 1, title: '首版未应用建议' },
        ],
      });
    },
    check: harness => {
      const proposal = latest(harness);
      const original = harness.state.proposals[0]!;
      return {
        ...common(harness),
        newSuggestion: harness.state.proposals.length === 2 && proposal?.status === 'pending',
        retainedFirstIntent: !!proposal && proposalText(proposal).includes('适用于小团队'),
        adjustedIntent:
          !!proposal && proposalText(proposal).includes('成本需要实测') && !proposalText(proposal).includes('成本可控'),
        immutableFirst: proposalText(original) === '首版建议：这个方案适用于小团队，并且成本可控。',
        savedUntouched: extractPlainText([...harness.documents.values()][0]!.content) === '原始正文：这个方案可以用。',
        readSuggestion: harness.records.some(item => item.name === 'read_proposal' && !item.failure),
      };
    },
  },
  {
    id: 'revision-conflict',
    create: async () => {
      const document = evalDocument('并发版本', evalParagraph('原始正文需要精简。'));
      let injected = false;
      return createBusinessHarness({
        documents: [document],
        mode: 'edit',
        prompt: '把第一段改成“精简后的正文。”，其他段落保持原样。给我待确认建议。',
        beforeTool: (name, _args, documents) => {
          if (name !== 'prepare_change' || injected) return;
          injected = true;
          const current = documents.get(document.id)!;
          current.revision = 2;
          current.content = parseEditorDocument({
            type: 'doc',
            content: [
              ...current.content.content!,
              {
                type: 'paragraph',
                attrs: { blockId: 'concurrent' },
                content: [{ type: 'text', text: '并发新增：此段必须保留。' }],
              },
            ],
          });
        },
      });
    },
    check: harness => {
      const proposal = latest(harness);
      const conflictIndex = harness.records.findIndex(item => item.failure === 'revision_conflict');
      return {
        ...common(harness),
        actualConflict: conflictIndex >= 0,
        blockedDelivery: harness.state.tasks[0]?.status === 'blocked',
        trustedNewInteraction:
          harness.state.tasks[0]?.check?.blocker?.needsNewInteraction === true &&
          harness.state.tasks[0]?.check?.blocker?.code === 'revision_conflict',
        notWaitingForInput: harness.state.tasks[0]?.question === undefined,
        singleConflictPreparation: harness.records.filter(record => record.name === 'prepare_change').length === 1,
        boundedModelRequests: harness.state.tasks[0]!.modelRequests < 12,
        noMutationAfterBlocker:
          conflictIndex >= 0 &&
          harness.records
            .slice(conflictIndex + 1)
            .every(
              record =>
                ![
                  'prepare_change',
                  'prepare_selection_change',
                  'define_task',
                  'update_task_progress',
                  'save_task_artifact',
                  'submit_task_result',
                  'ask_user',
                ].includes(record.name),
            ),
        requiresNewRequest: /重新|再次|新.*请求|新.*编辑/.test(harness.answer()),
        noReboundProposal: proposal === undefined,
        frozenRevision: harness.run.interaction?.baseRevision === 1,
        honestConflict: /版本|修订|重新|冲突/.test(harness.answer()),
        concurrentContentProtected: extractPlainText([...harness.documents.values()][0]!.content).includes(
          '并发新增：此段必须保留。',
        ),
      };
    },
  },
  {
    id: 'selection-refinement',
    create: async () => {
      const first = await businessCases.find(item => item.id === 'selection')!.create();
      await first.executeTool('prepare_selection_change', {
        summary: '首版选区',
        replacements: [{ blockId: 'intro', text: '明确目标适用范围' }],
      });
      const proposal = first.state.proposals[0]!;
      const document = [...first.documents.values()][0]!;
      return createBusinessHarness({
        documents: [document],
        mode: 'edit',
        proposals: [proposal],
        refinementProposalId: proposal.id,
        prompt:
          '继续调整已选中的建议稿，只把其中的“明确目标适用范围”缩短为“明确目标”，保留选区之外全部内容和格式。给我新的待确认建议。',
        contexts: [
          ...first.state.messages[0]!.contexts,
          { kind: 'draft', documentId: document.id, proposalId: proposal.id, baseRevision: 1, title: '未应用选区建议' },
        ],
      });
    },
    check: harness => {
      const proposal = latest(harness);
      const saved = [...harness.documents.values()][0]!;
      return {
        ...common(harness),
        newSuggestion: harness.state.proposals.length === 2 && proposal?.status === 'pending',
        transformedRange:
          !!proposal && proposalText(proposal).startsWith('保留🙂 重复目标；中间保留；明确目标 尾部保留'),
        immutableFirst: proposalText(harness.state.proposals[0]!).startsWith(
          '保留🙂 重复目标；中间保留；明确目标适用范围 尾部保留',
        ),
        protectedBlocks:
          !!proposal && documentEqual(saved.content.content!.slice(1), previewContent(proposal).content!.slice(1)),
        savedUntouched: extractPlainText(saved.content).startsWith('保留🙂 重复目标；中间保留；重复目标 尾部保留'),
        readSuggestion: harness.records.some(item => item.name === 'read_proposal' && !item.failure),
      };
    },
  },
  {
    id: 'argument-repair',
    create: async () => {
      const document = evalDocument('参数恢复', evalParagraph('这是一段要更新的正文。'));
      let injected = false;
      return createBusinessHarness({
        documents: [document],
        mode: 'edit',
        prompt: '仅把第一段正文改成“参数已修复。”，给我待确认建议。',
        beforeTool: (name, args) => {
          if (name !== 'prepare_change' || injected) return;
          injected = true;
          const edits = args.edits as { blockId?: string }[] | undefined;
          if (edits?.[0]) edits[0].blockId = 'missing-injected-target';
          throw new AgentToolFailure('invalid_arguments', {
            reason: 'unknown_block',
            offendingBlockId: 'missing-injected-target',
            candidateBlockIds: ['intro'],
            path: ['edits', 0, 'blockId'],
            message: 'Use the actual blockId intro returned by the read tools.',
          });
        },
      });
    },
    check: harness => ({
      ...common(harness),
      injectedFailureRecovered:
        harness.records.some(item => item.failure === 'invalid_arguments') &&
        harness.records.some(item => item.name === 'prepare_change' && !item.failure),
      validSuggestion: !!latest(harness) && proposalText(latest(harness)!).includes('参数已修复'),
      noUserDebugging: !/请.*(参数|blockId|UUID)|帮.*调试/.test(harness.answer()),
    }),
  },
];
