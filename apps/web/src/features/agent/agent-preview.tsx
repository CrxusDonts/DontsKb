import { Component, useEffect, useRef, type ReactNode } from 'react';
import { parseEditorDocument, type EditorDocument, type EditorBlock } from '@dontskb/editor';
import { DocumentEditor } from '../editor/document-editor';
import { compareDocumentVersions } from '../documents/version-diff';
import type { AgentProposal } from './agent-types';

function object(value: unknown): Record<string, unknown> | null { return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null; }
export function readAgentPreview(proposal: AgentProposal) {
 try {
  const preview = object(proposal.preview); const document = object(preview?.document); const before = object(preview?.before);
  if (!document) return null;
  const beforeContent = before?.content ? parseEditorDocument(before.content) : null;
  return { action: proposal.action ?? 'content', metadata: preview, title: typeof document.title === 'string' ? document.title : '无标题', after: document.content ? parseEditorDocument(document.content) : null, before: before && beforeContent ? { title: typeof before.title === 'string' ? before.title : '无标题', content: beforeContent } : null, changedBlocks: Array.isArray(preview?.changedBlockIds) ? preview.changedBlockIds.length : null };
 } catch { return null; }
}
function nodeText(node: EditorBlock): string { return node.text ?? node.content?.map(nodeText).join('') ?? (node.type === 'assetImage' ? '图片' : node.type === 'diagram' ? '图表' : '内容块'); }
export function AgentTextChanges({ before, after }: { before: { title: string; content: EditorDocument }; after: { title: string; content: EditorDocument } }) { const diff = compareDocumentVersions(before, after); return <section className="agent-text-diff" aria-label="文字修改明细"><h3>文字修改明细</h3>{diff.title ? <p><del>原标题：{diff.title.before}</del><ins>新标题：{diff.title.after}</ins></p> : null}{diff.blocks.map((block, index) => <div key={index}><strong>{({ added: '新增', removed: '删除', modified: '修改', moved: '移动' })[block.kind]} · {block.afterPosition ?? block.beforePosition} 块</strong>{block.before ? <del>删除／原文：{nodeText(block.before)}</del> : null}{block.after ? <ins>新增／建议：{nodeText(block.after)}</ins> : null}</div>)}{!diff.blocks.length && !diff.title ? <p>标题和正文未改变。</p> : null}</section>; }
class PreviewBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
 state = { failed: false };
 static getDerivedStateFromError() { return { failed: true }; }
 componentDidCatch() { this.props.onFailure(); }
 render() { return this.state.failed ? <p role="alert">内容预览无法显示，请重新生成提案。</p> : this.props.children; }
}
export function AgentPreview({ proposal, onFailure, onReadyChange }: { proposal: AgentProposal; onFailure: () => void; onReadyChange: (ready: boolean) => void }) {
 const preview = readAgentPreview(proposal);
 const root = useRef<HTMLDivElement>(null);
 const updateReady = useRef(() => {});
 useEffect(() => {
  const element = root.current; if (!element || !preview || (preview.action === 'content' && !preview.before)) { onReadyChange(false); return; }
  const imageCount = (node: EditorBlock): number => (node.type === 'diagram' || node.type === 'assetImage' ? 1 : 0) + (node.content?.reduce((total, child) => total + imageCount(child), 0) ?? 0);
  const expected = (preview.after ? imageCount(preview.after) : 0) + (preview.before ? imageCount(preview.before.content) : 0);
  const inspect = () => { const images = [...element.querySelectorAll('img')]; onReadyChange(images.length >= expected && images.every(image => image.complete && image.naturalWidth > 0) && !element.querySelector('.block-feedback-error')); };
  updateReady.current = inspect; const observer = new MutationObserver(inspect); observer.observe(element, { childList: true, subtree: true, attributes: true }); inspect();
  return () => { observer.disconnect(); };
 }, [proposal.id, onReadyChange]);
 if (!preview) return <p role="alert">无法验证修改预览，不能确认此提案。</p>;
 return <PreviewBoundary onFailure={onFailure}><p>{({ content: '修改文章内容', create: '新建文章', move: '移动文章', trash: '移入回收站', restore: '从回收站恢复' })[preview.action]}</p><p>{Array.isArray(preview.metadata?.targetPath) ? `目标位置：${preview.metadata.targetPath.join(' / ')}` : ''}</p>{Array.isArray(preview.metadata?.affectedPages) ? <details open><summary>实际影响 {preview.metadata.affectedPages.length} 篇文章</summary><ul>{preview.metadata.affectedPages.map((value, index) => { const page = object(value); return page ? <li key={index}>{String(page.title ?? '无标题')} · {Array.isArray(page.beforePath) ? page.beforePath.join(' / ') : '新建'} → {Array.isArray(page.afterPath) ? page.afterPath.join(' / ') : ''}{page.afterStatus === 'trashed' ? '（回收站）' : ''}</li> : null; })}</ul></details> : null}<p>{preview.changedBlocks === null ? '' : `${preview.changedBlocks} 个内容块发生变化 · `}本次确认将应用完整提案。</p>{preview.before && preview.after ? <AgentTextChanges before={preview.before} after={{ title: preview.title, content: preview.after }} /> : null}<div ref={root} onLoadCapture={() => updateReady.current()} onErrorCapture={() => onReadyChange(false)} className="agent-preview-columns"><section><h3>原文 · 修改前</h3>{preview.before ? <><h4>{preview.before.title}</h4><DocumentEditor content={preview.before.content} editable={false} onChange={() => {}} ariaLabel="修改前原文" /></> : <p>{preview.action === 'create' ? '此操作将新建文章。' : preview.action === 'restore' ? '文章当前位于回收站。' : '原文快照不可用。请重新生成完整预览。'}</p>}</section><section><h3>建议 · 修改后</h3><h4>{preview.title}</h4>{preview.after ? <DocumentEditor content={preview.after} editable={false} onChange={() => {}} ariaLabel="修改后预览" /> : <p>{preview.action === 'trash' ? '文章将移入回收站。' : preview.action === 'restore' ? '文章将从回收站恢复。' : '正文保持不变。'}</p>}</section></div></PreviewBoundary>;
}
