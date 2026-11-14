import type { Editor } from '@tiptap/react';
import { createContext, type Dispatch, type SetStateAction } from 'react';

export interface ToolbarBinding {
  editor: Editor;
  isComposing: () => boolean;
  openFind: () => void;
}

export const EditorToolbarHost = createContext<Dispatch<SetStateAction<ToolbarBinding | null>> | null>(null);
