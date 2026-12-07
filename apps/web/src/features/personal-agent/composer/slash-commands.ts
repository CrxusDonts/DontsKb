export const MAX_COMPACT_INSTRUCTION_CODE_POINTS = 500;

const SLASH_COMMAND_HEAD_PATTERN = /^\/([^\s]+)(?:\s+([\s\S]*))?$/;

export type VisualSlashCommandId =
  | 'visual'
  | 'mindmap'
  | 'chart'
  | 'metrics'
  | 'timeline'
  | 'tabs'
  | 'mermaid'
  | 'widget';

export type AgentSlashCommandId = 'compact' | VisualSlashCommandId;
export type AgentSlashCommandKind = 'compact' | 'visual_prompt';

export interface ParsedCompactCommand {
  kind: 'compact';
  instruction: string | null;
  instructionCodePoints: number;
  tooLong: boolean;
}

export interface ParsedVisualPromptCommand {
  kind: 'visual_prompt';
  id: VisualSlashCommandId;
  name: string;
  token: string;
  modeLabel: string;
  argument: string | null;
  expandedPrompt: string;
}

export type ParsedAgentSlashCommand = ParsedCompactCommand | ParsedVisualPromptCommand;

export function countUnicodeCodePoints(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

export interface CompactSlashCommandDefinition {
  kind: 'compact';
  id: 'compact';
  name: string;
  token: string;
  insertText: string;
  argumentHint: string;
  description: string;
  aliases: readonly string[];
}

export interface VisualSlashCommandDefinition {
  kind: 'visual_prompt';
  id: VisualSlashCommandId;
  name: string;
  token: string;
  insertText: string;
  argumentHint: string;
  description: string;
  aliases: readonly string[];
  modeLabel: string;
  promptPrefix: string;
  emptyArgPrompt: string;
}

export type AgentSlashCommandDefinition = CompactSlashCommandDefinition | VisualSlashCommandDefinition;

export const AGENT_SLASH_COMMANDS: readonly AgentSlashCommandDefinition[] = [
  {
    kind: 'compact',
    id: 'compact',
    name: '/compact',
    token: 'compact',
    insertText: '/compact ',
    argumentHint: '可选：保留重点',
    description: '压缩较早对话上下文，释放窗口空间',
    aliases: ['compact', '压缩', '上下文'],
  },
  {
    kind: 'visual_prompt',
    id: 'visual',
    name: '/图解',
    token: 'visual',
    insertText: '/图解 ',
    argumentHint: '可选：主题',
    description: '自动选用最合适的图表、脑图或卡片呈现',
    aliases: ['图解', 'tujie', 'visual', 'diagram', '画图'],
    modeLabel: '图解模式',
    promptPrefix: '请优先使用合适的可视化组件（图表、脑图、指标卡、时间线或流程图）清晰呈现：',
    emptyArgPrompt: '请把上面的内容整理成最合适的可视化图解呈现',
  },
  {
    kind: 'visual_prompt',
    id: 'mindmap',
    name: '/脑图',
    token: 'mindmap',
    insertText: '/脑图 ',
    argumentHint: '可选：主题',
    description: '用思维导图梳理结构与层级',
    aliases: ['脑图', '思维导图', 'naotu', 'mindmap'],
    modeLabel: '思维导图模式',
    promptPrefix: '请使用思维导图（dontskb-mindmap）清晰梳理：',
    emptyArgPrompt: '请把上面的内容整理成思维导图（dontskb-mindmap），保留核心结构与要点',
  },
  {
    kind: 'visual_prompt',
    id: 'chart',
    name: '/图表',
    token: 'chart',
    insertText: '/图表 ',
    argumentHint: '可选：主题',
    description: '用柱状、折线或饼图对比数值',
    aliases: ['图表', '数据图', 'tubiao', 'chart'],
    modeLabel: '数据图表模式',
    promptPrefix: '请使用数据图表（dontskb-chart）清晰对比呈现：',
    emptyArgPrompt: '请把上面的关键数据整理成数据图表（dontskb-chart）呈现',
  },
  {
    kind: 'visual_prompt',
    id: 'metrics',
    name: '/指标',
    token: 'metrics',
    insertText: '/指标 ',
    argumentHint: '可选：主题',
    description: '用核心指标卡提炼关键结论',
    aliases: ['指标', '指标卡', 'zhibiao', 'metrics', 'kpi'],
    modeLabel: '指标卡模式',
    promptPrefix: '请使用核心指标卡（dontskb-metrics）提炼总览：',
    emptyArgPrompt: '请把上面的核心结论提炼成指标卡（dontskb-metrics）总览',
  },
  {
    kind: 'visual_prompt',
    id: 'timeline',
    name: '/时间线',
    token: 'timeline',
    insertText: '/时间线 ',
    argumentHint: '可选：主题',
    description: '按时间线或阶段演进拆解',
    aliases: ['时间线', '排期', 'shijianxian', 'timeline', 'roadmap'],
    modeLabel: '时间线模式',
    promptPrefix: '请使用时间线（dontskb-timeline）按阶段拆解：',
    emptyArgPrompt: '请把上面的过程或计划整理成时间线（dontskb-timeline）呈现',
  },
  {
    kind: 'visual_prompt',
    id: 'tabs',
    name: '/对比',
    token: 'tabs',
    insertText: '/对比 ',
    argumentHint: '可选：主题',
    description: '用多标签页分方案或分视角对照',
    aliases: ['对比', '标签页', 'duibi', 'tabs', 'compare'],
    modeLabel: '多标签对比模式',
    promptPrefix: '请使用多标签页（dontskb-tabs）分方案或分视角对照：',
    emptyArgPrompt: '请把上面的多方案或不同视角整理成多标签页（dontskb-tabs）对照',
  },
  {
    kind: 'visual_prompt',
    id: 'mermaid',
    name: '/流程图',
    token: 'mermaid',
    insertText: '/流程图 ',
    argumentHint: '可选：主题',
    description: '用 Mermaid 绘制架构、流程或时序图',
    aliases: ['流程图', '架构图', '时序图', 'liuchengtu', 'mermaid', 'flow'],
    modeLabel: '流程图模式',
    promptPrefix: '请使用 Mermaid 流程图/架构图清晰绘制：',
    emptyArgPrompt: '请把上面的链路或架构整理成 Mermaid 图呈现',
  },
  {
    kind: 'visual_prompt',
    id: 'widget',
    name: '/交互',
    token: 'widget',
    insertText: '/交互 ',
    argumentHint: '可选：主题',
    description: '生成可交互的内联 HTML 微件（滑块/模拟/演示）',
    aliases: ['交互', '微件', '互动', 'jiaohu', 'widget', 'ui', 'html'],
    modeLabel: '交互微件模式',
    promptPrefix: '请先参考内置技能 interactive-visual，生成一个紧凑无外链的交互微件（dontskb-widget）来演示：',
    emptyArgPrompt: '请先参考内置技能 interactive-visual，把上面的概念做成一个紧凑可交互的内联微件（dontskb-widget）',
  },
];

const COMMAND_BY_KEY = new Map<string, AgentSlashCommandDefinition>();
for (const command of AGENT_SLASH_COMMANDS) {
  COMMAND_BY_KEY.set(command.token.toLowerCase(), command);
  COMMAND_BY_KEY.set(command.name.replace(/^\//, '').toLowerCase(), command);
}

export function parseAgentSlashCommand(rawText: string): ParsedAgentSlashCommand | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const match = SLASH_COMMAND_HEAD_PATTERN.exec(trimmed);
  if (!match) return null;
  const head = match[1]?.toLowerCase() ?? '';
  const command = COMMAND_BY_KEY.get(head);
  if (!command) return null;

  const rawArg = match[2]?.trim() ?? '';
  if (command.kind === 'compact') {
    const instruction = rawArg.length > 0 ? rawArg : null;
    const instructionCodePoints = instruction ? countUnicodeCodePoints(instruction) : 0;
    return {
      kind: 'compact',
      instruction,
      instructionCodePoints,
      tooLong: instructionCodePoints > MAX_COMPACT_INSTRUCTION_CODE_POINTS,
    };
  }

  const argument = rawArg.length > 0 ? rawArg : null;
  return {
    kind: 'visual_prompt',
    id: command.id,
    name: command.name,
    token: command.token,
    modeLabel: command.modeLabel,
    argument,
    expandedPrompt: argument ? `${command.promptPrefix}${argument}` : command.emptyArgPrompt,
  };
}

export function scoreSlashCommandMatch(command: AgentSlashCommandDefinition, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 100;
  const displayToken = command.name.replace(/^\//, '').toLowerCase();
  if (command.token === q || displayToken === q) return 120;
  if (command.token.startsWith(q) || displayToken.startsWith(q)) return 100;
  for (const alias of command.aliases) {
    const lower = alias.toLowerCase();
    if (lower === q) return 110;
    if (lower.startsWith(q)) return 90;
    if (lower.includes(q)) return 75;
  }
  if (command.description.toLowerCase().includes(q)) return 40;
  return 0;
}
