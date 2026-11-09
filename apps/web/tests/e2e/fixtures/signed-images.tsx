import '../../../src/styles/tailwind.css';
import { createBackendClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
// In-memory editor; Java metadata and byte endpoints are supplied by the browser test.
import { createRoot } from 'react-dom/client';
import { createAssetAccess } from '../../../src/features/assets/asset-access';
import { AssetContentProvider, createAssetContent } from '../../../src/features/assets/asset-content';
import type { AuthEvent } from '../../../src/features/auth/auth-session';
import { DocumentEditor } from '../../../src/features/editor/document-editor';
import '../../../src/features/editor/editor-content.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const listeners = new Set<(event: AuthEvent) => void>();
const subscribe = (listener: (event: AuthEvent) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const access = createAssetAccess({
  apiClient: createBackendClient(location.origin),
  fetch: (input, init) => fetch(input, init),
  origin: location.origin,
  subscribe,
});
const content = createAssetContent({
  access,
  fetch: (input, init) => fetch(input, init),
  subscribe,
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
});
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <button
      onClick={() => {
        for (const listener of listeners) listener('signed-out');
      }}
    >
      退出图片预览
    </button>
    <AssetContentProvider value={content}>
      <DocumentEditor
        documentId="signed-image-fixture"
        editable={!new URLSearchParams(location.search).has('readonly')}
        onChange={() => {}}
        content={{
          type: 'doc',
          content: [
            {
              type: 'assetImage',
              attrs: {
                blockId: 'image',
                assetId: '11111111-1111-4111-8111-111111111111',
                filename: 'pixel.png',
                mimeType: 'image/png',
                size: 68,
                alt: '私有图片',
              },
            },
          ],
        }}
      />
    </AssetContentProvider>
  </QueryClientProvider>,
);
