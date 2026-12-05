export const MAX_COMPACT_INSTRUCTION_CODE_POINTS = 500;

const COMPACT_COMMAND_PATTERN = /^\/compact(?:\s+([\s\S]*))?$/i;

export interface ParsedCompactCommand {
  kind: 'compact';
  instruction: string | null;
  instructionCodePoints: number;
  tooLong: boolean;
}

export type ParsedAgentSlashCommand = ParsedCompactCommand;

export function countUnicodeCodePoints(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

export function parseAgentSlashCommand(rawText: string): ParsedAgentSlashCommand | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const match = COMPACT_COMMAND_PATTERN.exec(trimmed);
  if (!match) return null;
  const rawInstruction = match[1]?.trim() ?? '';
  const instruction = rawInstruction.length > 0 ? rawInstruction : null;
  const instructionCodePoints = instruction ? countUnicodeCodePoints(instruction) : 0;
  return {
    kind: 'compact',
    instruction,
    instructionCodePoints,
    tooLong: instructionCodePoints > MAX_COMPACT_INSTRUCTION_CODE_POINTS,
  };
}

export interface AgentSlashCommandDefinition {
  id: 'compact';
  name: string;
  token: string;
  insertText: string;
  argumentHint: string;
  description: string;
  aliases: readonly string[];
}

export const AGENT_SLASH_COMMANDS: readonly AgentSlashCommandDefinition[] = [
  {
    id: 'compact',
    name: '/compact',
    token: 'compact',
    insertText: '/compact ',
    argumentHint: '可选：保留重点',
    description: '压缩较早对话上下文，释放窗口空间',
    aliases: ['compact', '压缩', '上下文'],
  },
];

export function scoreSlashCommandMatch(command: AgentSlashCommandDefinition, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 100;
  if (command.token === q) return 120;
  if (command.token.startsWith(q)) return 100;
  for (const alias of command.aliases) {
    const lower = alias.toLowerCase();
    if (lower.startsWith(q)) return 90;
    if (lower.includes(q)) return 75;
  }
  if (command.description.toLowerCase().includes(q)) return 40;
  return 0;
}
