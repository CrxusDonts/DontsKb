import type { Editor } from '@tiptap/react';
import { createContext, useContext } from 'react';

/**
 * Node views must gate their controls on this React value instead of reading
 * editor.isEditable at render time: Tiptap reuses a node view component as-is
 * when its node is unchanged, so a pure editability flip never re-renders it.
 * Hosts that never toggle editability can skip the provider; the hook then
 * falls back to the editor's current flag.
 */
const EditorEditabilityContext = createContext<boolean | null>(null);
export const EditorEditabilityProvider = EditorEditabilityContext.Provider;

export function useEditorEditable(editor: Editor): boolean {
  const provided = useContext(EditorEditabilityContext);
  return provided ?? Boolean(editor.isEditable);
}
