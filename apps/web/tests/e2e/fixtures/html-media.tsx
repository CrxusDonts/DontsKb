import { Button } from '@dontskb/ui/kit/button';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HtmlDialog, rememberHtmlDialogTrigger } from '../../../src/features/html/html-dialog';
import { HtmlDraftStore } from '../../../src/features/html/html-draft-store';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

const store = new HtmlDraftStore('03-05-html-media-fixture');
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
createRoot(document.getElementById('root')!).render(<Fixture />);
