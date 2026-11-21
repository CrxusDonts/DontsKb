import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';
import { createRoot } from 'react-dom/client';
import { AppProviders } from '../../../src/app/providers';
import { WorkspaceShell } from '../../../src/features/workspace/workspace-shell';

function Fixture() {
  return (
    <WorkspaceShell
      contentLayout="collection"
      documentTitle="收集箱"
      editor={<div>收集详情已迁移至收集弹窗内嵌助手。</div>}
    />
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
