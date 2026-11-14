import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DocumentTreeItem } from '../../../src/features/workspace/tree/document-tree';
import { SortablePageTree } from '../../../src/features/workspace/tree/sortable-page-tree';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const initial: DocumentTreeItem[] = Array.from({ length: 90 }, (_, i) => ({
  id: `page-${i}`,
  workspaceId: 'fixture',
  title: `页面 ${i}`,
  parentId: null,
  sortOrder: String(i).padStart(4, '0'),
  manualSortOrder: true,
  revision: 1,
}));
function Fixture() {
  const [items, setItems] = useState(initial);
  const [current, setCurrent] = useState('page-0');
  const editor = useRef<HTMLTextAreaElement>(null);
  return (
    <div style={{ display: 'flex', height: '100dvh' }}>
      <div className="page-tree-scroll" style={{ width: 280, overflow: 'auto', position: 'relative' }}>
        <SortablePageTree
          items={items}
          currentDocumentId={current}
          onOpenDocument={setCurrent}
          onMoveDocument={async input => setItems([...input.optimisticItems])}
        />
      </div>
      <main style={{ padding: 24 }}>
        <button
          onClick={() => {
            editor.current?.focus();
            setItems([{ ...initial[0]!, id: 'added', title: '新页面', sortOrder: '-1' }, ...initial]);
          }}
        >
          新增
        </button>
        <button
          onClick={() => {
            editor.current?.focus();
            setItems(initial);
          }}
        >
          删除
        </button>
        <button
          onClick={() => {
            editor.current?.focus();
            setCurrent('page-89');
          }}
        >
          定位
        </button>
        <textarea aria-label="正文编辑区" ref={editor} />
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
