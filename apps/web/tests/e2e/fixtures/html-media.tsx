import { createEditorExtensions } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import { EditorContent, useEditor } from '@tiptap/react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AssetContentProvider, createAssetContent } from '../../../src/features/assets/asset-content';
import { HtmlDialog, rememberHtmlDialogTrigger } from '../../../src/features/html/html-dialog';
import { HtmlDraftStore } from '../../../src/features/html/html-draft-store';
import { createHtmlNodeViewExtension } from '../../../src/features/html/html-node-view';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

const store = new HtmlDraftStore('03-05-html-media-fixture');
const articleWork = '<button onclick="this.textContent=2">1</button>';
const articleAssets = createAssetContent({
  fetch,
  access: { load: async () => new Blob([articleWork], { type: 'text/html' }) },
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});

function ArticleFixture() {
  const editor = useEditor({
    extensions: [
      ...createEditorExtensions().filter(extension => extension.name !== 'htmlEmbed'),
      createHtmlNodeViewExtension(),
    ],
    editable: false,
    content: {
      type: 'doc',
      content: [
        {
          type: 'htmlEmbed',
          attrs: {
            blockId: 'fixture-article-work',
            assetId: '11111111-1111-4111-8111-111111111111',
            filename: 'article.html',
            mimeType: 'text/html',
            size: articleWork.length,
            title: '交互图',
            height: 420,
            externalResources: false,
          },
        },
      ],
    },
  });
  return (
    <main>
      <p style={{ height: 2000 }}>文章开头</p>
      <AssetContentProvider value={articleAssets}>
        <EditorContent editor={editor} />
      </AssetContentProvider>
    </main>
  );
}

function Fixture() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState('');
  return (
    <main>
      <Button
        onClick={event => {
          rememberHtmlDialogTrigger(event.currentTarget);
          setOpen(true);
        }}
      >
        打开 HTML
      </Button>
      <output aria-label="保存结果">{saved}</output>
      {open && (
        <HtmlDialog
          draftKey="03-05-html-media"
          store={store}
          onClose={() => setOpen(false)}
          onSubmit={attrs => setSaved(attrs.title)}
          assetApi={{
            upload: async file => ({
              id: '11111111-1111-4111-8111-111111111111',
              filename: file.name,
              mimeType: file.type,
              size: file.size,
              sha256: 'fixture',
              createdAt: new Date().toISOString(),
            }),
          }}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(location.search === '?article' ? <ArticleFixture /> : <Fixture />);
