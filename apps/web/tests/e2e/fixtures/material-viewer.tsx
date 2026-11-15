import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MaterialViewer } from '../../../src/features/personal-agent/messages/material-viewer';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const material = {
  id: 'fixture',
  title: '合成材料示例',
  documentId: 'fixture',
  captureId: null,
  externalSource: null,
  revision: 1,
  sha256: 'fixture',
  characters: 18,
  readCharacters: 18,
  byteSize: 18,
};
const fail = new URLSearchParams(location.search).get('fail');
let initialFailed = false;
let moreFailed = false;
async function read(_task: string, _id: string, offset: number) {
  await new Promise(resolve => setTimeout(resolve, 350));
  if (offset === 0 && fail === 'initial' && !initialFailed) {
    initialFailed = true;
    throw new Error('synthetic initial failure');
  }
  if (offset !== 0 && fail === 'more' && !moreFailed) {
    moreFailed = true;
    throw new Error('synthetic continuation failure');
  }
  return offset === 0
    ? { material, offset, text: '这是一份用于检查界面的合成材料。', nextOffset: 18 }
    : { material, offset, text: '这是继续读取的内容。' };
}
function Fixture() {
  const [open, setOpen] = useState(false);
  return (
    <main className="min-h-dvh bg-kb-surface p-8 text-kb-fg">
      <button type="button" onClick={() => setOpen(true)}>
        打开材料
      </button>
      {open && <MaterialViewer taskId="fixture" materialId="fixture" read={read} close={() => setOpen(false)} />}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
