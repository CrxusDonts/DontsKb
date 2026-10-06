import '../../../src/styles/tailwind.css';
import { useCallback, useRef, useState } from 'react';
// Real review and editor components; only media bytes and approval are local fixtures.
import { createRoot } from 'react-dom/client';
import { type PreviewPosition, readAgentPreview } from '../../../src/features/agent/agent-preview';
import { AgentReview } from '../../../src/features/agent/agent-review';
import type { AgentProposal } from '../../../src/features/agent/agent-types';
import { AssetContentProvider } from '../../../src/features/assets/asset-content';
import { fixtureAssetContent } from './editor-blocks';
import '../../../src/styles/tokens.css';
import '../../../src/styles/workspace.css';
import '../../../src/features/editor/editor.css';
import '../../../src/features/agent/agent-panel.css';

const paragraph = (text: string, blockId: string) => ({
  type: 'paragraph',
  attrs: { blockId },
  content: [{ type: 'text', text }],
});
const before = {
  type: 'doc',
  content: [
    paragraph('原方案会在每次输入时提交，容易造成重复保存。', 'intro'),
    {
      type: 'codeBlock',
      attrs: { blockId: 'chart', language: 'mermaid' },
      content: [{ type: 'text', text: 'flowchart LR\n A[开始] --> B[保存]' }],
    },
    {
      type: 'assetImage',
      attrs: {
        blockId: 'image',
        assetId: '00000000-0000-4000-8000-000000000001',
        filename: '架构图.svg',
        mimeType: 'image/svg+xml',
        size: 128,
        widthPercent: 50,
      },
    },
    ...Array.from({ length: 8 }, (_, i) => paragraph(`第 ${i + 1} 项：原有内容，需要调整。`, `p${i}`)),
  ],
};
const after = structuredClone(before);
after.content[0] = paragraph('新方案会在停止输入后提交，能够避免重复保存。', 'intro');
after.content[1] = {
  type: 'codeBlock',
  attrs: { blockId: 'chart', language: 'mermaid' },
  content: [{ type: 'text', text: 'flowchart LR\n A[开始] --> C[防抖] --> B[保存]' }],
};
Object.assign(after.content[2]!.attrs, { widthPercent: 75 });
for (let i = 3; i < after.content.length; i++)
  after.content[i] = paragraph(`第 ${i - 2} 项：优化后的内容，保留上下文。`, `p${i - 3}`);
const refinementFixture = new URLSearchParams(location.search).has('refinement');
const initialProposal: AgentProposal = {
  runId: 'run',
  documentId: 'document',
  baseRevision: 1,
  digest: 'fixture',
  summary: '优化自动保存说明，更新流程图，并调整架构图宽度。',
  status: 'pending',
  expiresAt: '2099-01-01T00:00:00Z',
  id: 'preview',
  action: 'content',
  preview: {
    ...(refinementFixture ? { previous: { title: '上一版标题', content: before } } : {}),
    before: { title: '自动保存方案', content: before },
    document: { title: '自动保存与版本管理', content: after },
  },
};
function View() {
  const [open, setOpen] = useState(false);
  const [highlightToken, setHighlightToken] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [proposal, setProposal] = useState(initialProposal);
  const [chat, setChat] = useState(false);
  const [refining, setRefining] = useState(false);
  const position = useRef<PreviewPosition>({ scrollTop: 0, view: 'changes' });
  const changes = useRef<boolean[]>([]);
  const onReady = useCallback((value: boolean) => {
    if (changes.current.at(-1) !== value) changes.current.push(value);
    setReady(value);
  }, []);
  return (
    <AssetContentProvider value={fixtureAssetContent}>
      {refining && (
        <label>
          继续调整上一版
          <textarea autoFocus placeholder="描述你希望进一步调整的内容" />
        </label>
      )}
      {!open && (
        <button
          onClick={() => {
            setHighlightToken(value => value + 1);
            setReady(false);
            setOpen(true);
          }}
        >
          展开预览
        </button>
      )}
      {open && (
        <main
          className="agent-panel agent-panel-expanded agent-panel-reviewing"
          style={{ height: '100dvh', marginLeft: 'auto' }}
        >
          <div className="agent-mobile-review-switch">
            <button onClick={() => setChat(false)}>修改预览</button>
            <button onClick={() => setChat(true)}>对话</button>
          </div>
          <div className={`agent-workspace agent-workspace-review${chat ? ' with-chat' : ''}`}>
            <AgentReview
              proposal={proposal}
              preview={readAgentPreview(proposal)}
              position={position.current}
              highlightToken={highlightToken}
              ready={ready}
              failed={failed}
              applying={false}
              unsaved={false}
              chatOpen={chat}
              onChatToggle={() => setChat(value => !value)}
              onClose={() => setOpen(false)}
              onReady={onReady}
              onFailure={() => setFailed(true)}
              onApply={() => setProposal({ ...proposal, status: 'applied' })}
              onRefine={() => {
                setOpen(false);
                setRefining(true);
              }}
              onReject={() => setProposal({ ...proposal, status: 'rejected' })}
              onRegenerate={() => {}}
              onOpenDocument={() => setOpen(false)}
            />
            <section className="agent-thread">
              <p>对话保留在这里，可继续提出修改要求。</p>
            </section>
          </div>
        </main>
      )}
      <output hidden aria-label="状态变化">
        {changes.current.join(',')}
      </output>
    </AssetContentProvider>
  );
}
createRoot(document.getElementById('root')!).render(<View />);
