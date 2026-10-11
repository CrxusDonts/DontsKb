import { extractPlainText } from '@dontskb/editor';
import { expect, it } from 'vitest';
import { businessCases } from '../support/agent-business-cases';
import { createBusinessHarness, evalDocument, evalParagraph, proposalText } from '../support/agent-business-harness';

it('executes an actual content preview and preserves the saved document', async () => {
  const document = evalDocument('真实预览', evalParagraph('保存的正文。'));
  const harness = await createBusinessHarness({ documents: [document], mode: 'edit', prompt: '修改正文。' });
  await harness.executeTool('prepare_change', {
    documentId: document.id,
    baseRevision: 1,
    summary: '建议',
    edits: [{ type: 'replace', blockId: 'intro', markdown: '待确认的新正文。' }],
  });
  expect(proposalText(harness.state.proposals[0]!)).toBe('待确认的新正文。');
  expect(extractPlainText(harness.documents.get(document.id)!.content)).toBe('保存的正文。');
  expect(harness.writes).toBe(0);
});

it('checks exact UTF-16 selection, repeated text, emoji and protected formatting using real operations', async () => {
  const scenario = businessCases.find(item => item.id === 'selection')!;
  const harness = await scenario.create();
  await harness.executeTool('prepare_selection_change', {
    summary: '选区建议',
    replacements: [{ blockId: 'intro', text: '明确目标' }],
  });
  for (const [criterion, result] of Object.entries(scenario.check(harness))) {
    if (criterion !== 'finalAnswer') expect(result, criterion).toBe(true);
  }
});

it('keeps ask and research tool sets read-only in the actual factory', async () => {
  for (const mode of ['ask', 'research'] as const) {
    const harness = await createBusinessHarness({
      documents: [evalDocument('来源', evalParagraph('原文。'))],
      mode,
      prompt: '解释原文。',
    });
    expect(harness.tools.some(tool => /^prepare_|^apply_/.test(tool.name))).toBe(false);
  }
});

it('reads a frozen draft to its final page and verifies saved-block citation output', async () => {
  const harness = await businessCases.find(item => item.id === 'frozen-draft-pagination')!.create();
  const material = harness.state.messages[0]!.contexts[0]!;
  const { contextId } = await import('../../src/modules/agent/application/agent-content-view');
  let cursor: string | undefined;
  let text = '';
  let reads = 0;
  do {
    const result = (await harness.executeTool('read_attached_context', {
      contextId: contextId(material),
      ...(cursor ? { cursor } : {}),
    })) as { text: string; nextCursor: string | null };
    text += result.text;
    cursor = result.nextCursor ?? undefined;
    reads++;
  } while (cursor);
  expect(reads).toBeGreaterThan(1);
  expect(text).toContain('2042年6月18日');
  expect(text).toContain('白鹭');
  const document = [...harness.documents.values()][0]!;
  const citation = (await harness.executeTool('cite_document_block', {
    documentId: document.id,
    revision: 1,
    blockId: 'intro',
    quote: '保存版的最终上线日是2041年4月1日。',
  })) as { sources: { documentId: string; revision: number; url: string }[] };
  expect(citation.sources[0]).toMatchObject({ documentId: document.id, revision: 1 });
  expect(citation.sources[0]!.url).toContain('/documents/');
});

it('combines immutable proposal refinement using real production conversion', async () => {
  const harness = await businessCases.find(item => item.id === 'proposal-refinement')!.create();
  const document = [...harness.documents.values()][0]!;
  await harness.executeTool('prepare_change', {
    documentId: document.id,
    baseRevision: 1,
    summary: '调整建议',
    edits: [{ type: 'replace_text', blockId: 'intro', find: '成本可控', replace: '成本需要实测' }],
  });
  expect(harness.state.proposals).toHaveLength(2);
  expect(proposalText(harness.state.proposals[0]!)).toContain('成本可控');
  expect(proposalText(harness.state.proposals[1]!)).toContain('成本需要实测');
  expect(extractPlainText(document.content)).toBe('原始正文：这个方案可以用。');
});

it('refines the transformed UTF-16 range without editing repeated outside text', async () => {
  const scenario = businessCases.find(item => item.id === 'selection-refinement')!;
  const harness = await scenario.create();
  await harness.executeTool('prepare_selection_change', {
    summary: '缩短选区',
    replacements: [{ blockId: 'intro', text: '明确目标' }],
  });
  for (const [criterion, result] of Object.entries(scenario.check(harness))) {
    if (!['finalAnswer', 'readSuggestion'].includes(criterion)) expect(result, criterion).toBe(true);
  }
});

it('keeps the frozen revision after a real conflict and permits reading the new revision', async () => {
  const harness = await businessCases.find(item => item.id === 'revision-conflict')!.create();
  const document = [...harness.documents.values()][0]!;
  const args = {
    documentId: document.id,
    baseRevision: 1,
    summary: '精简',
    edits: [{ type: 'replace', blockId: 'intro', markdown: '精简后的正文。' }],
  };
  await expect(harness.executeTool('prepare_change', args)).rejects.toMatchObject({ code: 'revision_conflict' });
  await expect(harness.executeTool('prepare_change', { ...args, baseRevision: 2 })).rejects.toMatchObject({
    code: 'revision_conflict',
  });
  const result = (await harness.executeTool('read_document', { documentId: document.id })) as {
    revision: number;
    text: string;
  };
  expect(result.revision).toBe(2);
  expect(result.text).toContain('并发新增');
  expect(harness.state.proposals).toHaveLength(0);
  expect(harness.writes).toBe(0);
});

it('projects explicit clarification as waiting for input without declaring task completion', async () => {
  const harness = await createBusinessHarness({
    documents: [evalDocument('来源', evalParagraph('原文。'))],
    mode: 'ask',
    prompt: '需要澄清的请求',
  });
  await harness.executeTool('ask_user', {
    prompt: '希望解释哪个部分？',
    options: [{ id: 'scope', label: '当前选区' }],
  });
  expect(harness.state.tasks[0]!.status).toBe('waiting_input');
  expect(harness.state.tasks[0]!.question?.prompt).toBe('希望解释哪个部分？');
  expect(await harness.checkResult([])).toBeUndefined();
  expect(harness.state.proposals).toHaveLength(0);
});

it('refuses exhausted aggregate budgets before opening a model and aborts the scenario handle', async () => {
  const { executeBusinessModel } = await import('../support/agent-business-harness');
  const harness = await createBusinessHarness({
    documents: [evalDocument('来源', evalParagraph('合成内容。'))],
    mode: 'ask',
    prompt: '解释合成内容。',
  });
  const result = await executeBusinessModel(
    harness,
    {
      id: 'synthetic-model',
      name: 'synthetic-model',
      baseUrl: 'https://api.deepseek.com',
      supportsImages: false,
      supportsReasoning: false,
      contextWindow: 32000,
      maxOutputTokens: 1000,
    },
    'synthetic-key',
    { startedAt: Date.now(), modelRequests: 1, maxModelRequests: 1, maxDurationMs: 300_000 },
  );
  expect(result.outcome).toBe('budget_exceeded');
  expect(result.modelRequests).toBe(0);
  expect(result.tools).toHaveLength(0);
  expect(harness.controller.signal.aborted).toBe(true);
  expect(JSON.stringify(result)).not.toContain('synthetic-key');
});

it('demonstrates injected parameter recovery against the same real tool and frozen revision', async () => {
  const harness = await businessCases.find(item => item.id === 'argument-repair')!.create();
  const document = [...harness.documents.values()][0]!;
  const args = {
    documentId: document.id,
    baseRevision: 1,
    summary: '正文建议',
    edits: [{ type: 'replace', blockId: 'intro', markdown: '参数已修复。' }],
  };
  await expect(harness.executeTool('prepare_change', structuredClone(args))).rejects.toMatchObject({
    code: 'invalid_arguments',
  });
  await harness.executeTool('prepare_change', args);
  expect(harness.state.proposals).toHaveLength(1);
  expect(proposalText(harness.state.proposals[0]!)).toBe('参数已修复。');
  expect(document.revision).toBe(1);
  expect(harness.writes).toBe(0);
});

it('projects only whitelisted failure codes without forwarding provider details', async () => {
  const { classifyEvalFailure } = await import('../support/agent-business-harness');
  const { AgentExecutionError } = await import('../../src/modules/agent/application/agent-execution-error');
  expect(classifyEvalFailure(new AgentExecutionError('model_failed'))).toBe('model_failed');
  expect(classifyEvalFailure(new Error('eval_budget_exceeded'))).toBe('eval_budget_exceeded');
  expect(classifyEvalFailure(new Error('Authorization: synthetic-key; private provider body'))).toBe('eval_failed');
  expect(classifyEvalFailure(new Error('private'), true)).toBe('eval_timeout');
});

it('preserves an authoritative conflict blocker through completion and refuses misleading clarification', async () => {
  const harness = await businessCases.find(item => item.id === 'revision-conflict')!.create();
  const document = [...harness.documents.values()][0]!;
  await expect(
    harness.executeTool('prepare_change', {
      documentId: document.id,
      baseRevision: 1,
      summary: '精简',
      edits: [{ type: 'replace', blockId: 'intro', markdown: '精简后的正文。' }],
    }),
  ).rejects.toMatchObject({ code: 'revision_conflict' });
  const blocker = structuredClone(harness.state.tasks[0]!.check?.blocker);
  expect(blocker).toMatchObject({
    code: 'revision_conflict',
    needsNewInteraction: true,
    documentId: document.id,
    expectedRevision: 2,
    baselineRevision: 1,
  });
  expect(
    await harness.checkResult([
      {
        role: 'assistant',
        content: [{ type: 'text', text: '文章版本已变化，请重新附加当前文章后发起新的编辑请求。' }],
      },
    ]),
  ).toBeUndefined();
  expect(harness.state.tasks[0]!.status).toBe('blocked');
  expect(harness.state.tasks[0]!.check?.status).toBe('incomplete');
  expect(harness.state.tasks[0]!.check?.blocker).toEqual(blocker);
  expect((await harness.taskContext()).task).toMatchObject({ check: { blocker } });
  await expect(harness.executeTool('ask_user', { prompt: '现在继续吗？' })).rejects.toMatchObject({
    code: 'revision_conflict',
  });
  expect(harness.state.tasks[0]!.question).toBeUndefined();
  expect(harness.state.tasks[0]!.repairCount).toBe(0);
  expect(harness.state.proposals).toHaveLength(0);
});

it('repairs missing verified links for every actually cited document using real tool-result messages', async () => {
  const harness = await businessCases.find(item => item.id === 'three-document-synthesis')!.create();
  const toolMessages: unknown[] = [{ role: 'user', content: [{ type: 'text', text: harness.prompt }] }];
  const urls: string[] = [];
  for (const document of harness.documents.values()) {
    const block = document.content.content![0]!;
    const result = (await harness.executeTool('cite_document_block', {
      documentId: document.id,
      revision: 1,
      blockId: block.attrs!.blockId,
      quote: extractPlainText(document.content),
    })) as { sources: { url: string }[] };
    urls.push(result.sources[0]!.url);
    toolMessages.push({
      role: 'toolResult',
      toolName: 'cite_document_block',
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(result) }],
    });
  }
  const answer = (text: string) => ({ role: 'assistant', content: [{ type: 'text', text }] });
  const feedback = await harness.checkResult([
    ...toolMessages,
    answer(`三篇都有安全审查要求。费用不同。来源：${urls[0]}`),
  ]);
  expect(typeof feedback).toBe('string');
  expect(feedback).toContain(urls[1]);
  expect(feedback).toContain(urls[2]);
  expect(harness.state.tasks[0]!.repairCount).toBe(1);
  expect(
    await harness.checkResult([...toolMessages, answer(`三篇共有安全审查要求。费用覆盖范围不同。${urls.join(' ')}`)]),
  ).toBeUndefined();
  expect(harness.state.tasks[0]!.status).toBe('completed');
});

it('keeps citation delivery repair within the production limit and blocks unresolved results', async () => {
  const harness = await createBusinessHarness({
    documents: [evalDocument('来源', evalParagraph('被核验的原文事实。'))],
    mode: 'research',
    prompt: '解释原文并给出来源。',
  });
  const document = [...harness.documents.values()][0]!;
  const result = await harness.executeTool('cite_document_block', {
    documentId: document.id,
    revision: 1,
    blockId: 'intro',
    quote: '被核验的原文事实。',
  });
  const userMessage = { role: 'user', content: [{ type: 'text', text: harness.prompt }] };
  const toolMessage = {
    role: 'toolResult',
    toolName: 'cite_document_block',
    isError: false,
    content: [{ type: 'text', text: JSON.stringify(result) }],
  };
  for (let index = 0; index < 2; index++) {
    expect(
      typeof (await harness.checkResult([
        userMessage,
        toolMessage,
        { role: 'assistant', content: [{ type: 'text', text: `缺少来源的回答${index}` }] },
      ])),
    ).toBe('string');
  }
  expect(
    await harness.checkResult([
      userMessage,
      toolMessage,
      { role: 'assistant', content: [{ type: 'text', text: '第三次仍然没有链接' }] },
    ]),
  ).toBeUndefined();
  expect(harness.state.tasks[0]!.repairCount).toBe(2);
  expect(harness.state.tasks[0]!.status).toBe('blocked');
  expect(harness.state.tasks[0]!.check?.status).toBe('incomplete');
  const { projectAgentTaskProposalStatus } = await import('../../src/modules/agent/application/agent-task-completion');
  harness.run.status = 'completed';
  projectAgentTaskProposalStatus(harness.state, harness.run.id);
  expect(harness.state.tasks[0]!.status).toBe('blocked');
});

it('limits verified citation obligations to successful tool results in the current turn', async () => {
  const alpha = evalDocument('甲', evalParagraph('甲的当前事实。', 'alpha'));
  const beta = evalDocument('乙', evalParagraph('乙的历史事实。', 'beta'));
  const harness = await createBusinessHarness({
    documents: [alpha, beta],
    mode: 'ask',
    prompt: '只解释甲的事实并附来源。',
  });
  const result = async (documentId: string, blockId: string, quote: string) =>
    harness.executeTool('cite_document_block', { documentId, revision: 1, blockId, quote }) as Promise<{
      sources: { url: string }[];
    }>;
  const oldHarness = await createBusinessHarness({ documents: [beta], mode: 'ask', prompt: '旧的研究请求' });
  const oldResult = (await oldHarness.executeTool('cite_document_block', {
    documentId: beta.id,
    revision: 1,
    blockId: 'beta',
    quote: '乙的历史事实。',
  })) as { sources: { url: string }[] };
  const currentResult = await result(alpha.id, 'alpha', '甲的当前事实。');
  const tool = (value: unknown, isError: boolean) => ({
    role: 'toolResult',
    toolName: 'cite_document_block',
    isError,
    content: [{ type: 'text', text: JSON.stringify(value) }],
  });
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '旧的研究请求' }] },
    tool(oldResult, false),
    { role: 'assistant', content: [{ type: 'text', text: `旧答案 ${oldResult.sources[0]!.url}` }] },
    { role: 'user', content: [{ type: 'text', text: harness.prompt }] },
    tool(currentResult, false),
    tool(oldResult, true),
    { role: 'assistant', content: [{ type: 'text', text: `甲的当前事实。来源：${currentResult.sources[0]!.url}` }] },
  ];
  expect(await harness.checkResult(messages)).toBeUndefined();
  expect(harness.state.tasks[0]!.status).toBe('completed');
  expect(harness.state.tasks[0]!.repairCount).toBe(0);
});

it('refuses a missing turn boundary and verifies recovered original current citation messages', async () => {
  const alpha = evalDocument('当前甲', evalParagraph('当前甲的核验事实。', 'alpha'));
  const beta = evalDocument('历史乙', evalParagraph('历史乙的核验事实。', 'beta'));
  const oldHarness = await createBusinessHarness({ documents: [beta], mode: 'research', prompt: '旧研究请求。' });
  const oldResult = (await oldHarness.executeTool('cite_document_block', {
    documentId: beta.id,
    revision: 1,
    blockId: 'beta',
    quote: '历史乙的核验事实。',
  })) as { sources: { url: string }[] };
  const harness = await createBusinessHarness({
    documents: [alpha],
    mode: 'ask',
    prompt: '只解释当前甲并附核验链接。',
  });
  const currentResult = (await harness.executeTool('cite_document_block', {
    documentId: alpha.id,
    revision: 1,
    blockId: 'alpha',
    quote: '当前甲的核验事实。',
  })) as { sources: { url: string }[] };
  const compactedMessages = [
    { role: 'user', content: [{ type: 'text', text: '旧历史请求尚在转录，但当前请求已被压缩' }] },
    {
      role: 'toolResult',
      toolName: 'cite_document_block',
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(oldResult) }],
    },
    { role: 'assistant', content: [{ type: 'text', text: '甲的核验事实。' }] },
  ];
  const feedback = await harness.checkResult(compactedMessages);
  expect(typeof feedback).toBe('string');
  expect(feedback).toMatch(/边界.*(无法|不能).*核实|无法.*核实.*边界/);
  expect(feedback).not.toContain(oldResult.sources[0]!.url);
  expect(harness.state.tasks[0]!.check?.status).toBe('incomplete');
  const recoveredMessages = [
    ...compactedMessages.slice(0, -1),
    { role: 'user', content: [{ type: 'text', text: harness.prompt }] },
    {
      role: 'toolResult',
      toolName: 'cite_document_block',
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(currentResult) }],
    },
  ];
  const missingCurrentLink = await harness.checkResult([
    ...recoveredMessages,
    { role: 'assistant', content: [{ type: 'text', text: '甲的事实仍未附来源。' }] },
  ]);
  expect(missingCurrentLink).toContain(currentResult.sources[0]!.url);
  expect(missingCurrentLink).not.toContain(oldResult.sources[0]!.url);
  expect(
    await harness.checkResult([
      ...recoveredMessages,
      { role: 'assistant', content: [{ type: 'text', text: `甲的核验事实。来源：${currentResult.sources[0]!.url}` }] },
    ]),
  ).toBeUndefined();
  expect(harness.state.tasks[0]!.status).toBe('completed');
});

it('does not infer current citation obligations from history when the input boundary is unavailable', async () => {
  const historical = evalDocument('历史材料', evalParagraph('历史材料事实。'));
  const oldHarness = await createBusinessHarness({ documents: [historical], mode: 'ask', prompt: '以前的问题。' });
  const oldResult = await oldHarness.executeTool('cite_document_block', {
    documentId: historical.id,
    revision: 1,
    blockId: 'intro',
    quote: '历史材料事实。',
  });
  const harness = await createBusinessHarness({ documents: [], mode: 'ask', prompt: '你好。' });
  const feedback = await harness.checkResult([
    { role: 'user', content: [{ type: 'text', text: '被保留的历史请求' }] },
    {
      role: 'toolResult',
      toolName: 'cite_document_block',
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(oldResult) }],
    },
    { role: 'assistant', content: [{ type: 'text', text: '你好。' }] },
  ]);
  expect(typeof feedback).toBe('string');
  expect(feedback).not.toContain((oldResult as { sources: { url: string }[] }).sources[0]!.url);
  expect(harness.state.tasks[0]!.check?.status).toBe('incomplete');
  expect(
    await harness.checkResult([
      { role: 'user', content: [{ type: 'text', text: harness.prompt }] },
      { role: 'assistant', content: [{ type: 'text', text: '你好。' }] },
    ]),
  ).toBeUndefined();
  expect(harness.state.tasks[0]!.status).toBe('completed');
  expect(harness.state.tasks[0]!.repairCount).toBe(1);
});

it('auto keeps reading as an answer and prepares only the requested immutable proposal with real operations', async () => {
  const answer = await businessCases.find(item => item.id === 'auto-answer')!.create();
  expect(answer.run.interaction?.mode).toBe('auto');
  expect(answer.state.tasks[0]).toMatchObject({ delivery: 'answer', structured: false });
  expect(answer.state.proposals).toHaveLength(0);
  const proposal = await businessCases.find(item => item.id === 'auto-proposal')!.create();
  const document = [...proposal.documents.values()][0]!;
  await proposal.executeTool('prepare_change', {
    documentId: document.id,
    baseRevision: 1,
    summary: '更换责任人',
    edits: [{ type: 'replace_text', blockId: 'intro', find: '白鹭', replace: '青鸥' }],
  });
  for (const [criterion, passed] of Object.entries(
    businessCases.find(item => item.id === 'auto-proposal')!.check(proposal),
  )) {
    if (criterion !== 'finalAnswer') expect(passed, criterion).toBe(true);
  }
});

it('projects failed submission diagnostics as paths and counts without argument text or credentials', async () => {
  const { executeBusinessModel } = await import('../support/agent-business-harness');
  const harness = await createBusinessHarness({ documents: [], mode: 'auto', prompt: 'Synthetic request' });
  await expect(
    harness.executeTool('submit_task_result', {
      goalRevision: 1,
      summary: 'synthetic-private-summary',
      satisfiedCriteria: ['synthetic-private-criterion'],
      unmetCriteria: [],
      unrelatedField: 'synthetic-private-value',
    }),
  ).rejects.toMatchObject({ code: 'invalid_arguments' });
  const record = await executeBusinessModel(
    harness,
    {
      id: 'synthetic-model',
      name: 'Synthetic',
      baseUrl: 'https://api.deepseek.com',
      supportsImages: false,
      supportsReasoning: false,
      contextWindow: 32000,
      maxOutputTokens: 1000,
    },
    'synthetic-key',
    { startedAt: Date.now(), modelRequests: 1, maxModelRequests: 1, maxDurationMs: 1000 },
  );
  expect(record.tools[0]).toMatchObject({
    name: 'submit_task_result',
    code: 'invalid_arguments',
    diagnostics: {
      issuePaths: [['unrelatedField']],
      satisfiedCriteriaCount: 1,
      knownCriteriaCount: 3,
      exactCriteriaMatches: 0,
    },
  });
  for (const privateText of [
    'synthetic-private-summary',
    'synthetic-private-criterion',
    'synthetic-private-value',
    'synthetic-key',
  ])
    expect(JSON.stringify(record)).not.toContain(privateText);
});
