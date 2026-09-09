import { createRoot } from 'react-dom/client';
import { useRef, useState } from 'react';
import { BrandSelect } from '../../../src/ui/brand-select';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
function Fixture() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');
  return <><button onClick={() => dialog.current?.showModal()}>打开筛选弹窗</button>
    <dialog ref={dialog} aria-label="筛选检查" style={{ padding: 32, background: 'var(--surface-raised)' }}>
      <BrandSelect aria-label="筛选范围" value={value} onValueChange={setValue}>
        <option value="">全部</option><option value="recent">最近访问</option>
      </BrandSelect>
      <output>{value || '全部'}</output>
      <button onClick={() => dialog.current?.close()}>关闭</button>
    </dialog></>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
