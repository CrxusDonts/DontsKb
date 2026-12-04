import { createStructuredClipboardPlugin } from '@dontskb/editor/browser/clipboard-plugin';
import { Extension } from '@tiptap/react';
import { getPlatform } from '../../../platform/runtime';

export { INTERNAL_CLIPBOARD_MIME } from '@dontskb/editor/browser/clipboard-codec';

interface ClipboardExtensionOptions {
  workspaceId: string | undefined;
}

export const ClipboardExtension = Extension.create<ClipboardExtensionOptions>({
  name: 'structuredClipboard',
  // Own text/HTML policy before the stock Link and CodeBlock paste handlers.
  priority: 1100,
  addOptions() {
    return { workspaceId: undefined };
  },
  addProseMirrorPlugins() {
    const { workspaceId } = this.options;
    return [
      createStructuredClipboardPlugin({
        getScope: () =>
          workspaceId === undefined ? undefined : { workspaceId, origin: getPlatform().apiOrigin },
      }),
    ];
  },
});
