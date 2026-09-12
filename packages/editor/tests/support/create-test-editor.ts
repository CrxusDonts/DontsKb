import { Editor, type Content } from '@tiptap/core';

import { createEditorExtensions } from '../../src/tiptap/create-editor-extensions';

export function createTestEditor(content: Content): Editor {
  return new Editor({ extensions: createEditorExtensions(), content });
}
