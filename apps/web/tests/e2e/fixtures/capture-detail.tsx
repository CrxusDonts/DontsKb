import { Button } from '@dontskb/ui/kit/button';
import { useCallback, useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProviders } from '../../../src/app/providers';
import type { Capture, CaptureDetailApi } from '../../../src/features/captures/capture-api';
import { CaptureDetail } from '../../../src/features/captures/detail/capture-detail';
import { CaptureDetailPanel } from '../../../src/features/captures/detail/capture-detail-panel';
import { CaptureCard } from '../../../src/features/captures/listing/capture-card';
import { AppShell } from '../../../src/features/shell/app-shell';
import { shellLayoutReducer } from '../../../src/features/shell/shell-layout-state';
import { captureFixture } from '../../unit/features/captures/capture-fixture';
import '../../../src/styles/tailwind.css';
import '../../../src/styles/tokens.css';
import '../../../src/styles/base.css';

const records = new Map<string, Capture>([
  [
    'thought',
    captureFixture({
      id: 'thought',
      kind: 'note',
      displayTitle: '关于锚定效应',
      userTitle: '关于锚定效应',
      sourceUrl: null,
      rawText: '人在估计数值时会受到先前信息的影响。',
      previewStatus: null,
      previewTitle: null,
      previewDescription: null,
    }),
  ],
  ['link', captureFixture({ id: 'link', displayTitle: '值得再读的文章', userTitle: '值得再读的文章' })],
]);
const api: CaptureDetailApi = {
  get: async id => records.get(id)!,
  update: async (id, input) => {
    await new Promise(resolve => setTimeout(resolve, 300));
    if (new URLSearchParams(location.search).has('save-error')) throw Error('暂时无法保存，请重试。');
    const capture = { ...records.get(id)!, ...input, revision: records.get(id)!.revision + 1 };
    capture.displayTitle = capture.userTitle || capture.previewTitle || capture.rawText;
    records.set(id, capture);
    return { captureId: id, revision: capture.revision, duplicateUrl: false, webPath: `/captures/${id}`, capture };
  },
  trash: async () => {
    throw Error('Fixture does not delete data');
  },
  restore: async () => {
    throw Error('Fixture does not restore data');
  },
};
function Fixture() {
  const mobile = window.innerWidth < 768;
  const [active, setActive] = useState<string | null>(null);
  const [action, setAction] = useState('');
  const guard = useRef<() => Promise<boolean>>(async () => true);
  const register = useCallback((next: () => Promise<boolean>) => {
    guard.current = next;
    return () => {
      guard.current = async () => true;
    };
  }, []);
  const [layout, dispatch] = useReducer(shellLayoutReducer, {
    sidebarCollapsed: false,
    rightPanel: null,
    mobileDrawerOpen: false,
  });
  const close = () => {
    void guard.current().then(ok => {
      if (ok) setActive(null);
    });
  };
  const panel = active ? (
    <CaptureDetailPanel id={active} capture={records.get(active)} onClose={close} fullPage={mobile} landmark={mobile}>
      <CaptureDetail
        id={active}
        api={api}
        compact
        preserveScroll
        registerDeparture={register}
        onBack={close}
        onAppend={() => setAction('已打开追加流程')}
        onArchive={() => setAction('已打开归档流程')}
        onAgent={() => setAction('已打开 Agent')}
      />
    </CaptureDetailPanel>
  ) : null;
  return (
    <AppShell
      layout={layout}
      dispatch={dispatch}
      sidebar={<div className="px-3 py-4 text-sm font-semibold">DontsKb</div>}
      topBar={<header className="flex h-[46px] items-center px-4 text-[13px] font-semibold">收集箱</header>}
      rightPanel={mobile ? null : panel}
      rightPanelOpen={!!active && !mobile}
      rightPanelLabel="收集详情"
      rightPanelSize="reading"
      onCloseRightPanel={close}
    >
      {mobile && active ? (
        panel
      ) : (
        <div className="mx-auto w-full max-w-[800px] space-y-3 p-5">
          {[...records.values()].map(capture => (
            <CaptureCard
              key={capture.id}
              capture={capture}
              onInspect={value => {
                setActive(value.id);
              }}
            />
          ))}
          <Button variant="ghost" onClick={() => setActive('thought')}>
            打开想法详情
          </Button>
          <output aria-label="最近动作">{action}</output>
        </div>
      )}
    </AppShell>
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <Fixture />
  </AppProviders>,
);
