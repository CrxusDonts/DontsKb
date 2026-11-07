import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { writeFileSync } from 'node:fs';
import fixture from '../fixtures/native-java/complete.json';
import { createContentExtensions } from '../../src/tiptap/create-content-extensions';
import { parseEditorDocument } from '../../src/content-schema';

describe('native Java editor content contract', () => {
  it('preserves every persisted schema10 node, mark and default through the real ProseMirror JSON boundary', () => {
    const parsed = parseEditorDocument(fixture);
    const schema = getSchema(createContentExtensions());
    const document = schema.nodeFromJSON(parsed);
    document.check();
    const json = document.toJSON(); // Editor.getJSON() delegates to state.doc.toJSON().
    if (process.env.NATIVE_EDITOR_FIXTURE_OUT) {
      writeFileSync(process.env.NATIVE_EDITOR_FIXTURE_OUT, `${JSON.stringify(json, null, 2)}\n`);
    } else {
      expect(json).toEqual(fixture);
    }
    expect(parseEditorDocument(json)).toEqual(json);
  });
});
