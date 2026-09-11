import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { projectSafeFacts, summarizeToolInput } from './agent-step-summary';

const COMPACT_AFTER_CHARACTERS = 24_000;
const KEEP_RECENT_CHARACTERS = 12_000;
const RESULT_NOTE =
  'Earlier tool result elided to save context. The facts below are still authoritative; re-read the target if you need its content again.';
const ARGUMENT_NOTE =
  'Earlier tool arguments elided to save context. The facts below still describe what was requested.';
type TextPart = { type: 'text'; text: string };
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function resultText(message: AgentMessage): string {
  return message.role === 'toolResult'
    ? message.content
        .filter(part => part.type === 'text')
        .map(part => (part as TextPart).text)
        .join('')
    : '';
}
function callArguments(message: AgentMessage): string {
  return message.role === 'assistant'
    ? message.content
        .filter(part => part.type === 'toolCall')
        .map(part => JSON.stringify(part.arguments) ?? '')
        .join('')
    : '';
}
const payloadCharacters = (message: AgentMessage) => resultText(message).length + callArguments(message).length;

function resultFacts(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    const facts = projectSafeFacts(parsed);
    const source = isRecord(parsed) ? parsed : undefined;
    if (source && 'nextCursor' in source) facts.hasMore = Boolean(source.nextCursor);
    if (Array.isArray(source?.items)) facts.itemCount = source.items.length;
    return facts;
  } catch {
    return {};
  }
}

/** Replaces an old payload with its bounded facts. Identity, order and call/result pairing never change. */
function compact(message: AgentMessage): AgentMessage {
  if (message.role === 'toolResult') {
    // An unresolved failure is the model's only repair input; eliding it would force a blind retry.
    if (message.isError) return message;
    const text = resultText(message);
    return {
      ...message,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            compacted: RESULT_NOTE,
            tool: message.toolName,
            originalCharacters: text.length,
            ...resultFacts(text),
          }),
        },
        ...message.content.filter(part => part.type !== 'text'),
      ],
    };
  }
  if (message.role !== 'assistant') return message;
  let elided = false;
  const content = message.content.map(part => {
    if (part.type !== 'toolCall') return part;
    const original = JSON.stringify(part.arguments) ?? '';
    elided = true;
    return {
      ...part,
      arguments: {
        compacted: ARGUMENT_NOTE,
        tool: part.name,
        originalCharacters: original.length,
        ...summarizeToolInput(part.arguments),
      },
    };
  });
  return elided ? { ...message, content } : message;
}

export type CompactionOptions = { compactAfterCharacters?: number; keepRecentCharacters?: number };

/**
 * Shrinks what older tool calls cost the model without rewriting history: the transcript and its
 * checkpoint keep every payload, only the next request sees the compacted copy.
 */
export function compactAgentContext(messages: AgentMessage[], options: CompactionOptions = {}): AgentMessage[] {
  try {
    const after = options.compactAfterCharacters ?? COMPACT_AFTER_CHARACTERS;
    const keep = options.keepRecentCharacters ?? KEEP_RECENT_CHARACTERS;
    if (messages.reduce((total, message) => total + payloadCharacters(message), 0) <= after) return messages;
    let recent = 0;
    let cut = messages.length;
    for (const message of [...messages].reverse()) {
      cut--;
      recent += payloadCharacters(message);
      if (recent >= keep) break;
    }
    return messages.map((message, index) => (index >= cut ? message : compact(message)));
  } catch {
    // Pi requires transformContext never to throw; an uncompacted context is still correct, only larger.
    return messages;
  }
}
