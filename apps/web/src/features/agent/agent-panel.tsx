import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useAuiState, useExternalStoreRuntime, type ThreadMessageLike } from '@assistant-ui/react';
import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown';
import { ArrowsIn, ArrowsOut, ChatCircle, Globe, PaperPlaneTilt, Plus, Stop, X } from '@phosphor-icons/react';
import { extractPlainText, parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import { Link } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { applicationIsPending } from './agent-provider';
import { DraftStore } from '../documents/draft-store';
import type { SaveStatus } from '../documents/save-controller';
export { attachSelectionToAgent } from './agent-provider';
import { affectedDocumentIds, applicationLockTarget, canApplyAgentProposal } from './agent-application-policy';
import { AgentExecutionDetails } from './agent-execution-details';
import { AgentHistory } from './agent-history';
import { AgentPreview, readAgentPreview } from './agent-preview';
import { safeAgentUrl } from './agent-stream';
import { useAgentConversation } from './use-agent-conversation';
import type { AgentContext, AgentProposal } from './agent-types';
import './agent-panel.css';

export interface AgentPanelProps {
 open: boolean; onClose: () => void; currentDocumentId?: string | undefined; documentTitle?: string | undefined; documentContent?: EditorDocument | undefined; documentRevision?: number | undefined; saveStatus?: SaveStatus | undefined;
 onOpenDocument?: ((documentId: string) => void) | undefined;
 beforeAgentApply?: ((documentId: string) => Promise<boolean>) | undefined;
 onApplied?: ((documentId: string) => void) | undefined;
 onApplyingChange?: ((documentId: string | null) => void) | undefined;
}

function Markdown() { return <MarkdownTextPrimitive smooth={false} className="agent-markdown" skipHtml urlTransform={safeAgentUrl} components={{ img: ({ alt }) => <span>[图片：{alt || '未加载外部图片'}]</span>, a: ({ href, children }) => href?.startsWith('/documents/') ? <Link to="/documents/$documentId" params={{ documentId: href.slice('/documents/'.length).split('#')[0] ?? '' }}>{children}</Link> : href ? <a href={href} target={href.startsWith('/') ? undefined : '_blank'} rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a> : <span>{children}</span> }} />; }
function Message() { const id = useAuiState(state => state.message.id); return <MessagePrimitive.Root className="agent-message" data-message-id={id}><MessagePrimitive.Parts components={{ Text: Markdown }} /></MessagePrimitive.Root>; }
const statusLabels: Record<string, string> = { queued: '等待上一条请求完成', running: '正在执行', waiting_confirmation: '修改尚未应用，等待确认', completed: '已完成', failed: '执行失败', cancelled: '已停止', interrupted: '运行已中断', pending: '尚未应用', executing: '正在应用', applied: '已应用', rejected: '已拒绝', conflict: '文章已变化，请重新生成预览', expired: '提案已过期，请重新生成' };


export function AgentPanel(props: AgentPanelProps) {
 const agent = useAgentConversation(); const { draft, snapshot } = agent;
 const [history, setHistory] = useState(false); const [expanded, setExpanded] = useState(false); const [width, setWidth] = useState(400); const [previewId, setPreviewId] = useState<string | null>(null); const [previewFailed, setPreviewFailed] = useState(false); const [previewReady, setPreviewReady] = useState(false); const [applying, setApplying] = useState<string | null>(null); const [unknownResult, setUnknownResult] = useState<string | null>(null);
 const [overlay, setOverlay] = useState(() => window.innerWidth < 1440); const root = useRef<HTMLElement>(null); const input = useRef<HTMLTextAreaElement>(null); const trigger = useRef<HTMLElement | null>(null); const composing = useRef(false); const receiptRequest = agent.applicationRequest; const lockedProposal = agent.applicationRef; const [verifying, setVerifying] = useState(false);
 useEffect(() => { if (applicationIsPending(agent.application)) { setApplying(agent.application!.proposal.id); setUnknownResult(agent.application!.proposal.id); } else { setApplying(null); setUnknownResult(null); } }, [agent.application]);
 const active = snapshot?.runs.find(run => run.status === 'running' || run.status === 'waiting_confirmation'); const pending = snapshot?.proposals.filter(proposal => proposal.status === 'pending') ?? [];
 const proposal = snapshot?.proposals.find(item => item.id === previewId); const preview = proposal ? readAgentPreview(proposal) : null;
 const models = agent.settings?.connections.filter(connection => connection.enabled).flatMap(connection => connection.models.filter(model => model.enabled).map(model => ({ ...model, connectionName: connection.name }))) ?? [];
 const selectedModel = draft.modelId || agent.settings?.defaultModelId || models[0]?.id || '';
 const unsupportedImage = draft.contexts.some(context => context.mimeType?.startsWith('image/')) && !models.find(model => model.id === selectedModel)?.supportsImages;
 const messages = useMemo<ThreadMessageLike[]>(() => [
  ...(snapshot?.messages ?? []).map(message => ({ id: message.id, role: message.role, content: [{ type: 'text' as const, text: message.text }], createdAt: new Date(message.createdAt) })),
  ...Object.entries(agent.live).filter(([runId]) => !snapshot?.messages.some(message => message.runId === runId && message.role === 'assistant')).map(([runId, text]) => ({ id: `live-${runId}`, role: 'assistant' as const, content: [{ type: 'text' as const, text }] })),
 ], [snapshot?.messages, agent.live]);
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
 useEffect(() => { const resize = () => setOverlay(window.innerWidth < 1440); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, []);
 useEffect(() => { if (!props.open) return; trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; input.current?.focus(); return () => trigger.current?.focus(); }, [props.open]);

 useEffect(() => { setPreviewId(null); setPreviewFailed(false); }, [agent.conversationId]);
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

 function closeTop() { if (previewId) setPreviewId(null); else if (history) setHistory(false); else props.onClose(); }
 if (!props.open) return null;
 const modal = overlay || expanded || !!proposal;
 return <AssistantRuntimeProvider runtime={runtime}>{modal ? <button className="agent-backdrop" aria-label="关闭助手覆盖层" onClick={closeTop} /> : null}<aside ref={root} className={`agent-panel${modal ? ' agent-panel-overlay' : ''}${expanded || proposal ? ' agent-panel-expanded' : ''}`} style={{ '--agent-width': `${width}px` } as React.CSSProperties} role={modal ? 'dialog' : 'complementary'} aria-modal={modal || undefined} aria-label="助手" onKeyDown={event => {
  if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); closeTop(); }
  if (modal && event.key === 'Tab') { const elements = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? []); const first = elements[0]; const last = elements.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }
 }}>
 {!modal ? <div className="agent-resize" role="separator" tabIndex={0} aria-label="调整助手宽度" aria-orientation="vertical" aria-valuemin={360} aria-valuemax={560} aria-valuenow={width} onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setWidth(value => Math.max(360, Math.min(560, value + (event.key === 'ArrowLeft' ? 20 : -20)))); } }} onPointerDown={event => { const start = event.clientX; const initial = width; const handle = event.currentTarget; handle.setPointerCapture(event.pointerId); handle.onpointermove = move => setWidth(Math.max(360, Math.min(560, initial + start - move.clientX))); handle.onpointerup = () => { handle.onpointermove = null; }; }} /> : null}
 <header className="agent-header"><button className="agent-title" disabled={!!applying} onClick={() => { setHistory(value => !value); setPreviewId(null); }}><ChatCircle size={19} /><span>{history ? '返回对话' : snapshot?.conversation.title ?? '新对话'}</span></button><button aria-label="新建会话" disabled={!!applying} title="新建会话" onClick={() => { agent.setConversationId(null); setHistory(false); }}><Plus size={19} /></button><button aria-label={expanded ? '收起宽阅读模式' : '展开宽阅读模式'} onClick={() => setExpanded(value => !value)}>{expanded ? <ArrowsIn size={19} /> : <ArrowsOut size={19} />}</button><button aria-label="关闭助手" onClick={props.onClose}><X size={19} /></button></header>
 <div className="agent-status" role="status" aria-live="polite">{agent.connection || (active ? statusLabels[active.status] : '')}</div>{agent.error ? <div className="agent-error" role="alert">{agent.error}</div> : null}
 {unknownResult ? <div className="agent-status" role="status">修改结果待核实。<button disabled={verifying} onClick={() => void verifyReceipt()}>{verifying ? '正在核实…' : '核实修改结果'}</button></div> : null}
 {history ? <AgentHistory agent={agent} onSelect={() => setHistory(false)} /> : proposal ? <><div className="agent-preview-scroll"><button onClick={() => setPreviewId(null)}>← 返回对话</button><h2>{preview?.title ?? '修改预览'}</h2><p>{proposal.summary}</p><p>{statusLabels[proposal.status]}</p><AgentPreview key={proposal.id} proposal={proposal} onFailure={() => setPreviewFailed(true)} onReadyChange={setPreviewReady} />{!previewReady ? <p role="status">等待完整预览加载。图片或图表加载失败时不能确认。</p> : null}{!!props.currentDocumentId && affectedDocumentIds(proposal).includes(props.currentDocumentId) && props.saveStatus && props.saveStatus !== 'saved' ? <p>此文章有未同步修改，请先保存并处理冲突。</p> : null}</div><footer className="agent-preview-actions">{['expired', 'conflict'].includes(proposal.status) ? <button onClick={() => { agent.updateDraft({ text: `请重新读取文章并重新生成提案：${proposal.summary}` }); setPreviewId(null); }}>重新生成提案</button> : null}<button disabled={!!applying || proposal.status !== 'pending'} onClick={() => void agent.act(async () => { await agent.decide(proposal, false); await agent.refresh(); })}>拒绝提案</button><button className="agent-primary" disabled={!!applying || proposal.status !== 'pending' || !preview || (preview.action === 'content' && !preview.before) || previewFailed || !previewReady || (!!props.currentDocumentId && affectedDocumentIds(proposal).includes(props.currentDocumentId) && !!props.saveStatus && props.saveStatus !== 'saved')} onClick={() => void approve(proposal)}>{applying === proposal.id ? '正在应用…' : proposal.action === 'trash' ? `将《${preview?.title ?? '文章'}》移入回收站` : proposal.action === 'create' ? `新建《${preview?.title ?? '文章'}》` : proposal.action === 'move' ? `确认移动《${preview?.title ?? '文章'}》` : proposal.action === 'restore' ? `恢复《${preview?.title ?? '文章'}》` : `确认修改《${preview?.title ?? '文章'}》`}</button></footer></> : <ThreadPrimitive.Root className="agent-thread"><ThreadPrimitive.Viewport ref={viewport} className="agent-messages" autoScroll={false} scrollToBottomOnRunStart={false} scrollToBottomOnInitialize={false} scrollToBottomOnThreadSwitch={false} onScroll={event => {
 const node = event.currentTarget; const previousTop = scrollState.current.top;
 if (!pagingAnchor.current) rememberScroll(node);
 if (node.scrollTop < previousTop && node.scrollTop < 80 && !agent.earlierError) void loadEarlierMessages();
 }}><div ref={messageContent} className="agent-message-content">
 {snapshot?.nextMessageCursor ? <div className="agent-earlier-messages"><button type="button" disabled={agent.loadingEarlier} onClick={() => void loadEarlierMessages()}>{agent.loadingEarlier ? '正在加载更早消息…' : agent.earlierError ? '重试加载更早消息' : '加载更早消息'}</button>{agent.earlierError ? <p role="alert">{agent.earlierError}</p> : null}</div> : null}
 {!messages.length ? <section className="agent-empty"><ChatCircle size={32} weight="light" /><h2>一起理清思路</h2><p>问问题，或描述你想修改的内容。</p>{['解释这篇文章', '润色选中内容', '检索并补充资料'].map(text => <button key={text} onClick={() => { agent.updateDraft({ text }); input.current?.focus(); }}>{text}</button>)}<p className="agent-muted">文章与选区需要显式附加后才会随问题发送。</p></section> : null}
 <ThreadPrimitive.Messages components={{ Message }} />
 {snapshot?.messages.filter(message => message.role === 'user' && message.contexts.length).map(message => <details key={message.id} className="agent-context-receipt"><summary>“{message.text.slice(0, 24)}”的已发送上下文 · {message.contexts.length} 项</summary>{message.contexts.map((context, index) => <ContextItem key={index} context={context} onOpen={props.onOpenDocument} />)}</details>)}
 {snapshot?.proposals.map(item => <article className="agent-proposal" key={item.id}><strong>{item.summary}</strong><p>{statusLabels[item.status]}</p><button onClick={() => { setPreviewId(item.id); setPreviewFailed(false); setPreviewReady(false); }}>查看修改</button>{item.status === 'applied' ? <button onClick={() => props.onOpenDocument?.(item.documentId)}>查看文章</button> : null}</article>)}
 {snapshot?.runs.map(run => <div className="agent-run" key={run.id}><details><summary>执行详情 · {statusLabels[run.status]}</summary><AgentExecutionDetails run={run} events={agent.events} onOpenDocument={props.onOpenDocument} /></details>{run.status === 'queued' ? <button onClick={() => void agent.cancel(run.id)}>移除排队请求</button> : run.status === 'interrupted' || run.status === 'failed' ? <button disabled={agent.busy || !!active} onClick={() => void agent.resume(run.id)}>继续运行</button> : null}</div>)}
 <ThreadPrimitive.ScrollToBottom className="agent-new-content">有新内容 ↓</ThreadPrimitive.ScrollToBottom>
 </div></ThreadPrimitive.Viewport><form className="agent-composer" onSubmit={event => { event.preventDefault(); if (!composing.current && !unsupportedImage) void agent.send(); }}>
 {agent.uploads.map(upload => <div className="agent-upload" key={upload.id}><span>{upload.file.name} · {upload.status === 'uploading' ? '正在上传…' : '上传失败'}</span>{upload.status === 'uploading' ? <progress aria-label={`上传 ${upload.file.name}`} /> : <><p role="alert">{upload.error}</p><button type="button" onClick={() => agent.retryUpload(upload.id)}>重试上传</button></>}<button type="button" onClick={() => agent.removeUpload(upload.id)}>{upload.status === 'uploading' ? '取消上传' : '移除附件'}</button></div>)}
 {draft.contexts.length ? <div className="agent-context-list">{draft.contexts.map((context, index) => <div key={index} className="agent-context-chip"><ContextItem context={context} onOpen={props.onOpenDocument} /><button type="button" aria-label={`移除${context.title ?? '上下文'}`} onClick={() => agent.updateDraft({ contexts: draft.contexts.filter((_, position) => position !== index) })}><X size={16} /></button></div>)}</div> : null}
 {props.currentDocumentId ? <button type="button" className="agent-attach" disabled={draft.contexts.length >= 12} onClick={attachArticle}>＋ 附加当前文章</button> : null}
 {unsupportedImage ? <p role="alert">当前模型不支持图片，请移除图片附件或选择支持图片的模型。</p> : null}{!models.length ? <p>先配置一个模型连接。<Link to="/settings">前往设置</Link>，已输入内容会保留。</p> : null}
 <label className="agent-input-label" htmlFor="agent-message-input">给助手的问题</label><textarea id="agent-message-input" ref={input} value={draft.text} maxLength={16000} rows={3} placeholder="输入问题或描述要做的事…" onChange={event => agent.updateDraft({ text: event.target.value })} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current && window.matchMedia('(pointer: fine)').matches) { event.preventDefault(); if (draft.text.trim() && models.length && !agent.busy && !unsupportedImage) void agent.send(); } }} />
 <div className="agent-composer-tools"><label className="agent-file">附加文件<input type="file" disabled={draft.contexts.length + agent.uploads.length >= 12} onChange={event => { const file = event.target.files?.[0]; if (file) agent.uploadFile(file); event.target.value = ''; }} /></label><span className="agent-network-status" title="配置可用时，助手会根据问题自动决定是否搜索或读取网页；实际调用可在执行详情查看。"><Globe size={17} />{agent.settings?.tavily.enabled && agent.settings.tavily.apiKeyConfigured ? '自动联网' : <Link to="/settings">联网未配置</Link>}</span><select aria-label="选择助手模型" value={selectedModel} onChange={event => agent.updateDraft({ modelId: event.target.value })}>{!models.length ? <option value="">未配置模型</option> : models.map(model => <option key={`${model.connectionName}:${model.id}`} value={model.id}>{model.name}</option>)}</select>{active?.status === 'running' ? <button type="button" aria-label="停止运行" disabled={agent.busy} onClick={() => void agent.cancel(active.id)}><Stop size={18} /></button> : null}<button type="submit" className="agent-primary" disabled={!draft.text.trim() || !models.length || agent.busy || !!applying || agent.uploads.length > 0 || unsupportedImage}><PaperPlaneTilt size={17} /><span>{pending.length ? '拒绝提案并发送新要求' : active?.status === 'running' ? '加入队列' : '发送'}</span></button></div>
 </form></ThreadPrimitive.Root>}
 </aside></AssistantRuntimeProvider>;
}
function ContextItem({ context, onOpen }: { context: AgentContext; onOpen?: ((id: string) => void) | undefined }) { return <details><summary>{context.kind === 'asset' ? '附件' : context.kind === 'selection' ? '选区' : context.kind === 'draft' ? '未保存草稿' : '文章'} · {context.title ?? '无标题'}</summary>{context.kind === 'asset' ? <p>附件将在发送时读取；不支持的格式只附加资源，不读取正文。</p> : context.text ? <p className="agent-context-text">{context.text}</p> : <p className="agent-context-text">{contextPlainText(context)}</p>}{context.documentId ? <button type="button" onClick={() => { if (context.documentId) onOpen?.(context.documentId); }}>打开当前文章</button> : null}</details>; }

function contextPlainText(context: AgentContext) { try { return extractPlainText(parseEditorDocument(context.content)) || '空文章'; } catch { return '文章将在发送时读取。'; } }
