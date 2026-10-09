import type { AgentContext } from './agent-types';

/** Derived current-page state never overwrites an explicitly frozen material. */
export function composeAgentContexts(
  explicit: readonly AgentContext[],
  current: AgentContext | undefined,
  excluded: readonly string[],
  freeze = true,
) {
  const contexts = [...explicit];
  if (
    current?.documentId &&
    !excluded.includes(current.documentId) &&
    !contexts.some(item => item.documentId === current.documentId)
  )
    contexts.unshift(current);
  // Explicit materials may represent different roles or versions of one page.
  // The page picker owns deduplication of its own page choices.
  const merged = contexts.slice(0, 12);
  return freeze ? structuredClone(merged) : merged;
}
