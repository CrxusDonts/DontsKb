export type EditorAiIntentId = 'polish' | 'summarize' | 'expand' | 'extract' | 'translate' | 'diagram';

export interface EditorAiIntent {
  id: EditorAiIntentId;
  label: string;
  blockLabel?: string;
  prompt: string;
}

export const EDITOR_AI_INTENTS: readonly EditorAiIntent[] = [
  {
    id: 'polish',
    label: '润色表达',
    blockLabel: '润色此块',
    prompt: '请润色这段表达，使其更清晰自然流畅，保持原意不变。',
  },
  {
    id: 'summarize',
    label: '总结解释',
    prompt: '请总结并清晰解释这段内容的核心要点。',
  },
  {
    id: 'expand',
    label: '扩写补充',
    prompt: '请扩写补充这段内容，丰富细节与论证，保持原有风格。',
  },
  {
    id: 'extract',
    label: '提取关键信息',
    prompt: '请从这段内容中提取关键信息、结论和可执行事项。',
  },
  {
    id: 'translate',
    label: '翻译为英文/中文',
    prompt: '请识别这段文字的语言：若为中文则翻译为地道英文，若为英文或其他语言则翻译为流畅中文。',
  },
  {
    id: 'diagram',
    label: '转为表格或流程图',
    prompt: '请根据这段内容的结构，将其整理为清晰的 Markdown 表格或 Mermaid 流程图。',
  },
] as const;

const intentById = new Map<EditorAiIntentId, EditorAiIntent>(EDITOR_AI_INTENTS.map(intent => [intent.id, intent]));

export function getEditorAiIntent(id: EditorAiIntentId): EditorAiIntent {
  const intent = intentById.get(id);
  if (!intent) throw new Error(`Unknown editor AI intent: ${id}`);
  return intent;
}
