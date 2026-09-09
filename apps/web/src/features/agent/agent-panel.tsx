import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useAuiState, useExternalStoreRuntime, type ThreadMessageLike } from '@assistant-ui/react';
import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown';
import { ArrowsIn, ArrowsOut, ClockCounterClockwise, Paperclip, Sparkle, PaperPlaneTilt, Plus, Stop, X } from '@phosphor-icons/react';
import { extractPlainText, parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import { Link } from '@tanstack/react-router';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { applicationIsPending } from './agent-provider';
import { DraftStore } from '../documents/draft-store';
import type { SaveStatus } from '../documents/save-controller';
export { attachSelectionToAgent } from './agent-provider';
import { affectedDocumentIds, applicationLockTarget, canApplyAgentProposal } from './agent-application-policy';
import { AgentReview } from './agent-review';
import { AgentTurnResult } from './agent-turn-result';
import { AgentHistory } from './agent-history';
import { readAgentPreview, type PreviewPosition } from './agent-preview';
import { safeAgentUrl, agentDocumentTarget } from './agent-stream';
import { useAgentConversation } from './use-agent-conversation';
import type { AgentContext, AgentProposal } from './agent-types';
import { agentStatusLabels as statusLabels, runMessageAnchor } from './agent-turns';
import './agent-panel.css';

export interface AgentPanelProps {
 open: boolean; onClose: () => void; currentDocumentId?: string | undefined; documentTitle?: string | undefined; documentContent?: EditorDocument | undefined; documentRevision?: number | undefined; saveStatus?: SaveStatus | undefined;
 onOpenDocument?: ((documentId: string) => void) | undefined;
 beforeAgentApply?: ((documentId: string) => Promise<boolean>) | undefined;
 onApplied?: ((documentId: string) => void) | undefined;
 onApplyingChange?: ((documentId: string | null) => void) | undefined;
}

function Markdown() { return <MarkdownTextPrimitive smooth={false} className="agent-markdown" skipHtml urlTransform={safeAgentUrl} components={{ img: ({ alt }) => <span>[图片：{alt || '未加载外部图片'}]</span>, a: ({ href, children }) => { const target=href ? agentDocumentTarget(href) : null; return target ? <Link to="/documents/$documentId" params={{documentId:target.documentId}} search={target.block ? {block:target.block} : {}}>{children}</Link> : href ? <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a> : <span>{children}</span>; } }} />; }
const MessageExtras = createContext<(id: string) => React.ReactNode>(() => null);
function Message() {
 const id = useAuiState(state => state.message.id);
 const role = useAuiState(state => state.message.role);
 const extras = useContext(MessageExtras);
 return <MessagePrimitive.Root className="agent-message" data-message-id={id} data-role={role}>
  <div className="agent-message-label">{role === 'user' ? '你' : <><Sparkle size={14} /> 助手</>}</div>
  <div className="agent-message-body"><MessagePrimitive.Parts components={{ Text: Markdown }} /></div>
  {extras(id)}
 </MessagePrimitive.Root>;
}



export function AgentPanel(props: AgentPanelProps) {
 const agent = useAgentConversation(); const { draft, snapshot } = agent;
 const [reviewChatOpen, setReviewChatOpen] = useState(false);
 const previewTrigger = useRef<HTMLElement | null>(null);
 const focusComposerOnClose = useRef(false);
 const reviewPositions = useRef(new Map<string, PreviewPosition>());
 const [history, setHistory] = useState(false); const [expanded, setExpanded] = useState(false); const [width, setWidth] = useState(440); const [previewId, setPreviewId] = useState<string | null>(null); const [previewFailed, setPreviewFailed] = useState(false); const [previewReady, setPreviewReady] = useState(false); const [applying, setApplying] = useState<string | null>(null); const [unknownResult, setUnknownResult] = useState<string | null>(null);
 const [overlay, setOverlay] = useState(() => window.innerWidth < 1100); const root = useRef<HTMLElement>(null); const input = useRef<HTMLTextAreaElement>(null); const trigger = useRef<HTMLElement | null>(null); const composing = useRef(false); const receiptRequest = agent.applicationRequest; const lockedProposal = agent.applicationRef; const [verifying, setVerifying] = useState(false);
 useEffect(() => { if (applicationIsPending(agent.application)) { setApplying(agent.application!.proposal.id); setUnknownResult(agent.application!.proposal.id); } else { setApplying(null); setUnknownResult(null); } }, [agent.application]);
 const active = snapshot?.runs.find(run => run.status === 'running' || run.status === 'waiting_confirmation'); const pending = snapshot?.proposals.filter(proposal => proposal.status === 'pending') ?? [];
 const proposal = snapshot?.proposals.find(item => item.id === previewId); const preview = useMemo(() => proposal ? readAgentPreview(proposal) : null, [proposal?.preview, proposal?.action]);
 if (proposal && !reviewPositions.current.has(proposal.id)) reviewPositions.current.set(proposal.id, { scrollTop: 0, view: 'changes' });
 const models = agent.settings?.connections.filter(connection => connection.enabled).flatMap(connection => connection.models.filter(model => model.enabled).map(model => ({ ...model, connectionName: connection.name }))) ?? [];
 const selectedModel = draft.modelId || agent.settings?.defaultModelId || models[0]?.id || '';
 const unsupportedImage = draft.contexts.some(context => context.mimeType?.startsWith('image/')) && !models.find(model => model.id === selectedModel)?.supportsImages;
 const messages = useMemo<ThreadMessageLike[]>(() => [
  ...(snapshot?.messages ?? []).map(message => ({ id: message.id, role: message.role, content: [{ type: 'text' as const, text: message.text }], createdAt: new Date(message.createdAt) })),
  ...Object.entries(agent.live).filter(([runId]) => !snapshot?.messages.some(message => message.runId === runId && message.role === 'assistant')).map(([runId, text]) => ({ id: `live-${runId}`, role: 'assistant' as const, content: [{ type: 'text' as const, text }] })),
  ...(snapshot?.runs ?? []).filter(run => ['queued', 'running', 'waiting_confirmation', 'interrupted', 'failed'].includes(run.status) && !runMessageAnchor(run.id, snapshot?.messages ?? [], agent.live)).map(run => ({ id: `run-${run.id}`, role: 'assistant' as const, content: [{ type: 'text' as const, text: run.status === 'waiting_confirmation' ? '有一项修改等待你确认。' : statusLabels[run.status] ?? '' }] })),
 ], [snapshot?.messages, snapshot?.runs, agent.live]);
 const canSend = !!draft.text.trim() && !!models.length && !agent.busy && !applying && agent.uploads.length === 0 && !unsupportedImage;
 const viewport = useRef<HTMLDivElement>(null); const messageContent = useRef<HTMLDivElement>(null);
 const scrollState = useRef({ conversationId: agent.conversationId, top: 0, follow: true, anchorId: '', anchorOffset: 0 });
 const pagingAnchor = useRef<{ state: typeof scrollState.current; firstId: string } | null>(null);
 async function loadEarlierMessages() {
  const node = viewport.current; if (!node || agent.loadingEarlier || pagingAnchor.current) return;
  rememberScroll(node);
  const anchor = { state: { ...scrollState.current, follow: false }, firstId: node.querySelector<HTMLElement>('[data-message-id]')?.dataset.messageId ?? '' }; pagingAnchor.current = anchor;
  const loaded = await agent.loadEarlier();
  if (!loaded && pagingAnchor.current === anchor) pagingAnchor.current = null;
 }
 function rememberScroll(node: HTMLDivElement) {
  const state = scrollState.current; state.top = node.scrollTop;
  state.follow = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
  const top = node.getBoundingClientRect().top;
  const anchor = [...node.querySelectorAll<HTMLElement>('[data-message-id]')].find(item => item.getBoundingClientRect().bottom > top);
  if (anchor) { state.anchorId = anchor.dataset.messageId ?? ''; state.anchorOffset = anchor.getBoundingClientRect().top - top; }
 }
 useLayoutEffect(() => {
  const node = viewport.current; const content = messageContent.current; if (!node || !content) return;
  if (scrollState.current.conversationId !== agent.conversationId) { pagingAnchor.current = null; scrollState.current = { conversationId: agent.conversationId, top: 0, follow: true, anchorId: '', anchorOffset: 0 }; }
  const restore = () => {
   const state = pagingAnchor.current?.state ?? scrollState.current;
   if (state.follow) node.scrollTop = node.scrollHeight;
   else {
    const anchor = [...node.querySelectorAll<HTMLElement>('[data-message-id]')].find(item => item.dataset.messageId === state.anchorId);
    node.scrollTop = anchor ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top - state.anchorOffset : state.top;
   }
   // Update the position before the programmatic scroll event; it must not request another page.
   state.top = node.scrollTop;
   if (pagingAnchor.current && node.querySelector<HTMLElement>('[data-message-id]')?.dataset.messageId !== pagingAnchor.current.firstId) { scrollState.current = { ...state }; pagingAnchor.current = null; }
  };
  restore();
  // assistant-ui commits its external-store messages after the panel render. Observe the
  // content itself so that the first render, streamed Markdown, and prepends all settle.
  const observer = new ResizeObserver(restore); observer.observe(content);
  return () => observer.disconnect();
 }, [agent.conversationId, props.open, history, previewId]);
 const runtime = useExternalStoreRuntime({ messages, convertMessage: message => message, isRunning: active?.status === 'running', onNew: async () => { await agent.send(); }, onCancel: async () => { if (active) await agent.cancel(active.id); } });
 useEffect(() => { const resize = () => setOverlay(window.innerWidth < 1100); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, []);
 useEffect(() => { if (!props.open) return; trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; input.current?.focus(); return () => trigger.current?.focus(); }, [props.open]);

 useEffect(() => {
  if (!previewId) return;
  const previous = previewTrigger.current;
  root.current?.querySelector<HTMLElement>('.agent-review h2')?.focus({ preventScroll: true });
  return () => { if (focusComposerOnClose.current) { focusComposerOnClose.current = false; input.current?.focus({preventScroll:true}); } else if (previous?.isConnected) previous.focus({ preventScroll: true }); else input.current?.focus({ preventScroll: true }); };
 }, [previewId]);
 useEffect(() => { setPreviewId(null); setPreviewFailed(false); reviewPositions.current.clear(); }, [agent.conversationId]);
 function refineProposal(item: AgentProposal) {
  agent.updateDraft({refineProposalId:item.id});
  if (previewId) { focusComposerOnClose.current = true; setPreviewId(null); }
  else input.current?.focus();
 }
 function attachArticle() { if (!props.currentDocumentId) return; const context: AgentContext = { kind: props.saveStatus && props.saveStatus !== 'saved' ? 'draft' : 'document', documentId: props.currentDocumentId, title: props.documentTitle ?? '无标题', ...(props.documentContent ? { content: structuredClone(props.documentContent) } : {}), ...(props.documentRevision ? { baseRevision: props.documentRevision } : {}) }; agent.updateDraft({ contexts: [...draft.contexts, context].slice(0, 12) }); }
 const terminalProposal = (item: AgentProposal) => ['applied', 'rejected', 'conflict', 'expired'].includes(item.status);
 function releaseApplication(item: AgentProposal) {
  if (!terminalProposal(item) || lockedProposal.current?.proposal.id !== item.id) return false;
  if (item.status === 'applied') props.onApplied?.(item.documentId);
  agent.setApplication({ proposal: item, conversationId: lockedProposal.current?.conversationId ?? agent.conversationId! }); setApplying(null); setUnknownResult(null); props.onApplyingChange?.(null);
  if (item.status !== 'applied') agent.setError(statusLabels[item.status] ?? '修改未应用');
  return true;
 }
 useEffect(() => {
  const executing = snapshot?.proposals.find(item => item.status === 'executing');
  if (executing && !applicationIsPending(lockedProposal.current) && agent.conversationId) {
   agent.setApplication({ proposal: executing, conversationId: agent.conversationId }); setApplying(executing.id); setUnknownResult(executing.id); props.onApplyingChange?.(applicationLockTarget(executing, props.currentDocumentId));
  }
  const current = snapshot?.proposals.find(item => item.id === lockedProposal.current?.proposal.id);
  if (current && applicationIsPending(lockedProposal.current) && terminalProposal(current) && !receiptRequest.current) releaseApplication(current);
 }, [snapshot]);
 useEffect(() => { if (applicationIsPending(lockedProposal.current)) props.onApplyingChange?.(applicationLockTarget(lockedProposal.current!.proposal, props.currentDocumentId)); }, [props.currentDocumentId]);
 async function approve(item: AgentProposal) {
  if (applicationIsPending(lockedProposal.current) || !agent.conversationId) return;
  agent.setApplication({ proposal: item, conversationId: agent.conversationId }); setApplying(item.id); props.onApplyingChange?.(applicationLockTarget(item, props.currentDocumentId)); agent.setError(''); let started = false;
  try {
   const draftStore = new DraftStore();
   if (!await canApplyAgentProposal(item, { readDraft: id => draftStore.get(id), beforeApply: props.beforeAgentApply, currentDocumentId: props.currentDocumentId, saveStatus: props.saveStatus })) throw new Error('此文章有未同步修改，请先保存并处理冲突');
   if (lockedProposal.current?.proposal.id !== item.id) return;
   started = true; receiptRequest.current = true;
   const result = await agent.decide(item, true);
   if (!releaseApplication(result)) setUnknownResult(item.id);
   await agent.refresh();
  } catch (failure) {
   if (started && lockedProposal.current) {
    setUnknownResult(item.id); agent.setError('');
    try { const state = await agent.refresh(); const result = state?.proposals.find(value => value.id === item.id); if (result && terminalProposal(result)) releaseApplication(result); } catch { /* Keep the lock until the original operation is reconciled. */ }
   } else if (!started) { agent.setApplication(null); setApplying(null); props.onApplyingChange?.(null); agent.setError(failure instanceof Error ? failure.message : '无法确认修改'); }
  } finally { receiptRequest.current = false; }
 }
 async function verifyReceipt() {
  const locked = lockedProposal.current; if (!locked || !applicationIsPending(locked) || receiptRequest.current) return;
  receiptRequest.current = true; setVerifying(true); agent.setError('');
  try {
   // Reconcile the exact proposal and digest. A GET alone cannot finish a durable executing intent.
   const result = await agent.decide(locked.proposal, true);
   if (!releaseApplication(result)) setUnknownResult(locked.proposal.id);
   await agent.refresh(locked.conversationId);
  } catch {
   try { const state = await agent.refresh(locked.conversationId); const result = state?.proposals.find(value => value.id === locked.proposal.id); if (result && terminalProposal(result)) releaseApplication(result); } catch { /* The next explicit verification repeats the same original proposal. */ }
  } finally { receiptRequest.current = false; setVerifying(false); }
 }

 // A modal review owns focus and makes the document behind it non-interactive.
 useEffect(() => {
  if (!props.open || !(overlay || expanded || proposal) || !root.current) return;
  const previous: Array<[HTMLElement, boolean]> = [];
  let child: HTMLElement = root.current;
  while (child.parentElement) {
   for (const sibling of child.parentElement.children) {
    if (sibling instanceof HTMLElement && sibling !== child && !sibling.classList.contains('agent-backdrop')) { previous.push([sibling, sibling.inert]); sibling.inert = true; }
   }
   child = child.parentElement;
   if (child === document.body) break;
  }
  return () => { for (const [element, inert] of previous) element.inert = inert; };
 }, [props.open, overlay, expanded, !!proposal]);
 function closeTop() { if (previewId) setPreviewId(null); else if (history) setHistory(false); else props.onClose(); }
 if (!props.open) return null;
 const modal = overlay || expanded || !!proposal;
 return <AssistantRuntimeProvider runtime={runtime}>{modal ? <button className="agent-backdrop" aria-label="关闭助手覆盖层" onClick={closeTop} /> : null}<aside ref={root} className={`agent-panel${modal ? ' agent-panel-overlay' : ''}${expanded || proposal ? ' agent-panel-expanded' : ''}${proposal ? ' agent-panel-reviewing' : ''}`} style={{ '--agent-width': `${width}px` } as React.CSSProperties} role={modal ? 'dialog' : 'complementary'} aria-modal={modal || undefined} aria-label="助手" onKeyDown={event => {
  if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); closeTop(); }
  if (modal && event.key === 'Tab') { const elements = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"], summary') ?? []).filter(element => element.getClientRects().length > 0); const first = elements[0]; const last = elements.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }
 }}>
 {!modal ? <div className="agent-resize" role="separator" tabIndex={0} aria-label="调整助手宽度" aria-orientation="vertical" aria-valuemin={360} aria-valuemax={560} aria-valuenow={width} onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setWidth(value => Math.max(360, Math.min(560, value + (event.key === 'ArrowLeft' ? 20 : -20)))); } }} onPointerDown={event => { const start = event.clientX; const initial = width; const handle = event.currentTarget; handle.setPointerCapture(event.pointerId); handle.onpointermove = move => setWidth(Math.max(360, Math.min(560, initial + start - move.clientX))); handle.onpointerup = () => { handle.onpointermove = null; }; }} /> : null}
 <header className="agent-header"><div className="agent-title"><Sparkle size={19} /><span>{snapshot?.conversation.title ?? '助手'}</span></div><button aria-label={history ? '返回对话' : '历史对话'} aria-pressed={history} disabled={!!applying} title="历史对话" onClick={() => { setHistory(value => !value); setPreviewId(null); }}><ClockCounterClockwise size={19} /></button><button aria-label="新建会话" disabled={!!applying} title="新建会话" onClick={() => { agent.setConversationId(null); setHistory(false); }}><Plus size={19} /></button><button aria-label={expanded ? '收起宽阅读模式' : '展开宽阅读模式'} onClick={() => setExpanded(value => !value)}>{expanded ? <ArrowsIn size={19} /> : <ArrowsOut size={19} />}</button><button aria-label="关闭助手" onClick={props.onClose}><X size={19} /></button></header>
 {proposal && <div className="agent-mobile-review-switch" role="group" aria-label="助手工作区"><button aria-pressed={!reviewChatOpen} onClick={() => setReviewChatOpen(false)}>修改预览</button><button aria-pressed={reviewChatOpen} onClick={() => setReviewChatOpen(true)}>对话</button></div>}
 <div className="agent-status" role="status" aria-live="polite">{agent.connection}</div>{agent.error ? <div className="agent-error" role="alert">{agent.error}</div> : null}
 {unknownResult ? <div className="agent-status" role="status">修改结果待核实。<button disabled={verifying} onClick={() => void verifyReceipt()}>{verifying ? '正在核实…' : '核实修改结果'}</button></div> : null}
 {history ? <AgentHistory agent={agent} onSelect={() => setHistory(false)} /> : <div className={`agent-workspace${proposal ? ` agent-workspace-review${reviewChatOpen ? ' with-chat' : ''}` : ''}`}>{proposal ? <AgentReview key={proposal.id} proposal={proposal} preview={preview} position={reviewPositions.current.get(proposal.id)!} ready={previewReady} failed={previewFailed} applying={!!applying} unsaved={!!props.currentDocumentId && affectedDocumentIds(proposal).includes(props.currentDocumentId) && !!props.saveStatus && props.saveStatus !== 'saved'} chatOpen={reviewChatOpen} onRefine={() => refineProposal(proposal)} onChatToggle={() => setReviewChatOpen(value => !value)} onClose={() => setPreviewId(null)} onReady={setPreviewReady} onFailure={() => setPreviewFailed(true)} onApply={() => void approve(proposal)} onReject={() => void agent.act(async () => { await agent.decide(proposal, false); await agent.refresh(); })} onRegenerate={() => { agent.updateDraft({ text: `请重新读取文章并重新生成提案：${proposal.summary}` }); setPreviewId(null); }} onOpenDocument={() => props.onOpenDocument?.(proposal.documentId)} /> : null}<ThreadPrimitive.Root className="agent-thread"><ThreadPrimitive.Viewport ref={viewport} className="agent-messages" autoScroll={false} scrollToBottomOnRunStart={false} scrollToBottomOnInitialize={false} scrollToBottomOnThreadSwitch={false} onScroll={event => {
 const node = event.currentTarget; const previousTop = scrollState.current.top;
 if (!pagingAnchor.current) rememberScroll(node);
 if (node.scrollTop < previousTop && node.scrollTop < 80 && !agent.earlierError) void loadEarlierMessages();
 }}><div ref={messageContent} className="agent-message-content">
 {snapshot?.nextMessageCursor ? <div className="agent-earlier-messages"><button type="button" disabled={agent.loadingEarlier} onClick={() => void loadEarlierMessages()}>{agent.loadingEarlier ? '正在加载更早消息…' : agent.earlierError ? '重试加载更早消息' : '加载更早消息'}</button>{agent.earlierError ? <p role="alert">{agent.earlierError}</p> : null}</div> : null}
 {!messages.length ? <section className="agent-empty"><div className="agent-empty-mark"><Sparkle size={28} weight="light" /></div><h2>一起理清思路</h2><p>从一个问题、一个想法，或眼前这篇文章开始。</p>{(props.currentDocumentId ? ['解释这篇文章', '帮我精简这篇文章', '检索并补充资料'] : ['搜索知识库中的相关内容', '帮我整理一个新想法', '搜索网页资料']).map(text => <button key={text} onClick={() => { agent.updateDraft({ text }); if (props.currentDocumentId && !draft.contexts.some(context => context.documentId === props.currentDocumentId)) attachArticle(); input.current?.focus(); }}>{text}</button>)}<p className="agent-muted">引用文章或选中文字，让回答更贴近你的内容。</p></section> : null}
 <MessageExtras.Provider value={id => {
 const message = snapshot?.messages.find(item => item.id === id);
 const runs = snapshot?.runs.filter(run => (runMessageAnchor(run.id, snapshot.messages, agent.live) ?? `run-${run.id}`) === id) ?? [];
 return <>
 {message?.role === 'user' && message.contexts.length ? <details className="agent-context-receipt"><summary>已引用 {message.contexts.length} 项上下文</summary>{message.contexts.map((context, index) => <ContextItem key={index} context={context} onOpen={props.onOpenDocument} />)}</details> : null}
 {runs.map(run => <AgentTurnResult key={run.id} run={run} proposals={snapshot?.proposals.filter(item => item.runId === run.id) ?? []} events={agent.events} busy={agent.busy || !!active} onOpenDocument={props.onOpenDocument} onCancel={() => void agent.cancel(run.id)} onResume={() => void agent.resume(run.id)} onRefine={refineProposal} onPreview={item => { previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setPreviewId(item.id); setPreviewFailed(false); setPreviewReady(false); }} />)}
 </>;
 }}><ThreadPrimitive.Messages components={{ Message }} /></MessageExtras.Provider>
 <ThreadPrimitive.ScrollToBottom className="agent-new-content">有新内容 ↓</ThreadPrimitive.ScrollToBottom>
 </div></ThreadPrimitive.Viewport><form className="agent-composer" onSubmit={event => { event.preventDefault(); if (!composing.current && canSend) void agent.send(); }}>
 {agent.uploads.map(upload => <div className="agent-upload" key={upload.id}><span>{upload.file.name} · {upload.status === 'uploading' ? '正在上传…' : '上传失败'}</span>{upload.status === 'uploading' ? <progress aria-label={`上传 ${upload.file.name}`} /> : <><p role="alert">{upload.error}</p><button type="button" onClick={() => agent.retryUpload(upload.id)}>重试上传</button></>}<button type="button" onClick={() => agent.removeUpload(upload.id)}>{upload.status === 'uploading' ? '取消上传' : '移除附件'}</button></div>)}
 {draft.contexts.length ? <div className="agent-context-list">{draft.contexts.map((context, index) => <div key={index} className="agent-context-chip"><ContextItem context={context} onOpen={props.onOpenDocument} /><button type="button" aria-label={`移除${context.title ?? '上下文'}`} onClick={() => agent.updateDraft({ contexts: draft.contexts.filter((_, position) => position !== index) })}><X size={16} /></button></div>)}</div> : null}
 {props.currentDocumentId ? <button type="button" className="agent-attach" disabled={draft.contexts.length >= 12} onClick={attachArticle}>＋ 附加当前文章</button> : null}
 {unsupportedImage ? <p role="alert">当前模型不支持图片，请移除图片附件或选择支持图片的模型。</p> : null}{!models.length ? <p>先配置一个模型连接。<Link to="/settings">前往设置</Link>，已输入内容会保留。</p> : null}
 <label className="agent-input-label" htmlFor="agent-message-input">给助手的问题</label><textarea id="agent-message-input" ref={input} value={draft.text} maxLength={16000} rows={2} placeholder="问点什么，或描述你想做的修改…" onChange={event => agent.updateDraft({ text: event.target.value })} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current && window.matchMedia('(pointer: fine)').matches) { event.preventDefault(); if (canSend) void agent.send(); } }} />
 {draft.refineProposalId ? <div className="agent-refinement-context"><span>继续调整：{snapshot?.proposals.find(item=>item.id===draft.refineProposalId)?.summary ?? '已选提案'}</span><button type="button" onClick={()=>agent.updateDraft({refineProposalId:undefined})}>取消继续调整</button><p>保留上一版，新建议仍需确认后才会应用。</p></div> : pending.length ? <p className="agent-muted">发送其他要求会放弃待确认提案。要保留修改基础，请先选择“继续调整”。</p> : null}<div className="agent-composer-tools"><label className="agent-file" title="附加文件"><Paperclip size={19} /><span className="agent-input-label">附加文件</span><input type="file" disabled={draft.contexts.length + agent.uploads.length >= 12} onChange={event => { const file = event.target.files?.[0]; if (file) agent.uploadFile(file); event.target.value = ''; }} /></label><select aria-label="选择助手模型" value={selectedModel} onChange={event => agent.updateDraft({ modelId: event.target.value })}>{!models.length ? <option value="">未配置模型</option> : models.map(model => <option key={`${model.connectionName}:${model.id}`} value={model.id}>{model.name}</option>)}</select>{active?.status === 'running' ? <button type="button" aria-label="停止运行" disabled={agent.busy} onClick={() => void agent.cancel(active.id)}><Stop size={18} /></button> : null}<button type="submit" className="agent-primary" disabled={!canSend}><PaperPlaneTilt size={17} /><span>{active?.status === 'running' ? '排队' : '发送'}</span></button></div>
 </form></ThreadPrimitive.Root></div>}
 </aside></AssistantRuntimeProvider>;
}
function ContextItem({ context, onOpen }: { context: AgentContext; onOpen?: ((id: string) => void) | undefined }) { return <details><summary>{context.proposalId ? '上一版提案' : context.kind === 'asset' ? '附件' : context.kind === 'selection' ? '选区' : context.kind === 'draft' ? '未保存草稿' : '文章'} · {context.title ?? '无标题'}</summary>{context.proposalId ? <p>本轮基于此前保存的建议稿继续调整，正式文章尚未因此修改。可在上一轮「查看修改」中查看完整建议。</p> : context.kind === 'asset' ? <p>附件将在发送时读取；不支持的格式只附加资源，不读取正文。</p> : context.text ? <p className="agent-context-text">{context.text}</p> : <p className="agent-context-text">{contextPlainText(context)}</p>}{context.documentId ? <button type="button" onClick={() => { if (context.documentId) onOpen?.(context.documentId); }}>打开当前文章</button> : null}</details>; }

function contextPlainText(context: AgentContext) { try { return extractPlainText(parseEditorDocument(context.content)) || '空文章'; } catch { return '文章将在发送时读取。'; } }
