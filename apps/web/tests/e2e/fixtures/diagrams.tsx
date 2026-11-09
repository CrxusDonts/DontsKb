import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AssetApi } from '../../../src/features/assets/asset-api';
import { AssetContentProvider, createAssetContent } from '../../../src/features/assets/asset-content';
import { DiagramDialog, DiagramServicesProvider } from '../../../src/features/diagrams/diagram-node-view';

import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/base.css';

const files = new Map<string, File>();
const client = createAssetContent({
  fetch: async input => new Response(files.get(String(input).split('/').at(-2)!) ?? ''),
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
function Fixture() {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<{ sourceAssetId: string; previewAssetId: string } | null>(null);
  const [count, setCount] = useState(0);
  const api = useMemo<AssetApi>(() => {
    let calls = 0;
    return {
      upload: async file => {
        calls++;
        setCount(calls);
        if (location.search.includes('fail') && calls === 2) throw new Error('fixture failure');
        const id = `00000000-0000-4000-8000-${String(calls).padStart(12, '0')}`;
        files.set(id, file);
        return {
          id,
          filename: file.name,
          mimeType: file.type,
          size: file.size,
          sha256: 'fixture',
          createdAt: new Date().toISOString(),
        };
      },
    };
  }, []);
  const services = useMemo(
    () => ({
      assetApi: api,
      onPending: (_id: string, value: boolean) => setPending(value),
      ...(location.search.includes('official')
        ? {}
        : { embedUrl: new URL('./diagram-embed.html', location.href).href }),
    }),
    [api],
  );
  return (
    <AssetContentProvider value={client}>
      <DiagramServicesProvider value={services}>
        <button onClick={() => setOpen(true)}>打开图表</button>
        <output aria-label="保存引用">{JSON.stringify(saved)}</output>
        <output aria-label="上传次数">{count}</output>
        <output aria-label="待保存">{String(pending)}</output>
        {open && (
          <DiagramDialog
            blockId="fixture"
            sourceAssetId={saved?.sourceAssetId ?? null}
            onClose={() => setOpen(false)}
            onSave={attrs => {
              setSaved(attrs);
              setOpen(false);
            }}
          />
        )}
      </DiagramServicesProvider>
    </AssetContentProvider>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
