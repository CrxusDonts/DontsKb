import { AgentApproval } from '@dontskb/ui/agent-approval';
import { ArrowLeftIcon, ChatCircleIcon, CheckCircleIcon } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { compareDocumentVersions } from '../documents/version-diff';
import { AgentPreview, type PreviewPosition, readAgentPreview } from './agent-preview';
import { AgentProposalSummary } from './agent-proposal-summary';
import { agentStatusLabels } from './agent-turns';
import type { AgentProposal } from './agent-types';

interface Props {
  proposal: AgentProposal;
  preview: ReturnType<typeof readAgentPreview>;
  position: PreviewPosition;
  ready: boolean;
  failed: boolean;
  applying: boolean;
  unsaved: boolean;
  chatOpen: boolean;
  onRefine?: (() => void) | undefined;
  onChatToggle: () => void;
  onClose: () => void;
  onReady: (ready: boolean) => void;
  onFailure: () => void;
  onApply: () => void;
  onReject: () => void;
  onRegenerate: () => void;
  onOpenDocument: () => void;
  highlightToken?: number | undefined;
}
export function AgentReview(props: Props) {
  const [mediaFailed, setMediaFailed] = useState(false);
  const { proposal, preview, position } = props;
  const scroll = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const restore = useRef<number | null>(position.scrollTop);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (!scroll.current || restore.current === null) return;
    scroll.current.scrollTop = restore.current;
    if (props.ready) restore.current = null;
  }, [props.ready]);
  useEffect(() => {
    if (!props.ready || !preview || (position.lastHighlightToken === props.highlightToken && position.highlighted))
      return;
    const candidates =
      position.view === 'changes'
        ? [...(scroll.current?.querySelectorAll<HTMLElement>('.state-switch-panel:not([hidden]) [data-change]') ?? [])]
        : [];
    let target = candidates.find(element => !element.closest('details:not([open])'));
    if (position.view === 'result' && preview.before && preview.after) {
      const diff = compareDocumentVersions(preview.before, { title: preview.title, content: preview.after });
      const id = diff.blocks.find(block => typeof block.after?.attrs?.blockId === 'string')?.after?.attrs?.blockId;
      target = diff.title
        ? (scroll.current?.querySelector<HTMLElement>('.agent-result-document > h3') ?? undefined)
        : typeof id === 'string'
          ? (scroll.current?.querySelector<HTMLElement>(`.agent-result-document [data-blockid="${CSS.escape(id)}"]`) ??
            undefined)
          : undefined;
    }
    if (!target) return;
    position.highlighted = true;
    position.lastHighlightToken = props.highlightToken;
    target.classList.add('agent-change-flash');
    const timer = window.setTimeout(() => target?.classList.remove('agent-change-flash'), 1200);
    return () => {
      window.clearTimeout(timer);
      target?.classList.remove('agent-change-flash');
    };
  }, [props.ready, props.highlightToken, proposal.preview, position]);
  const pending = proposal.status === 'pending' || proposal.status === 'executing';
  const blocked = props.applying
    ? '正在应用修改，请稍候…'
    : props.failed || !preview || (preview.action === 'content' && !preview.before)
      ? '预览无法验证，请重新生成提案。'
      : props.unsaved
        ? '此文章有未同步修改，请先保存并处理冲突。'
        : mediaFailed
          ? '图片或图表加载失败，请在最终效果中查看并重试。'
          : !props.ready
            ? '正在加载完整预览与图表…'
            : '';
  const action = {
    content: '应用修改',
    create: '创建文章',
    move: '确认移动',
    trash: '移入回收站',
    restore: '恢复文章',
  }[proposal.action ?? 'content'];
  const approvalLabel = `${{ content: '确认修改', create: '新建', move: '确认移动', trash: '移入回收站', restore: '恢复' }[proposal.action ?? 'content']}《${preview?.title ?? '文章'}》`;
  return (
    <section className="agent-review" aria-label="修改预览">
      <header className="agent-review-heading">
        <div className="agent-review-heading-actions">
          <Button variant="ghost" onClick={props.onClose} aria-label="关闭预览">
            <ArrowLeftIcon size={17} />
            返回对话
          </Button>
          <Button
            variant="ghost"
            className="agent-review-chat-toggle max-md:hidden"
            aria-pressed={props.chatOpen}
            onClick={props.onChatToggle}
          >
            <ChatCircleIcon size={17} />
            {props.chatOpen ? '收起对话' : '展开对话'}
          </Button>
        </div>
        <p className="agent-review-eyebrow">{proposal.status === 'pending' ? '审阅并确认' : '修改记录'}</p>
        <div className="agent-review-title">
          <h2 ref={title} tabIndex={-1}>
            {preview?.title ?? '修改预览'}
          </h2>
          <span data-status={proposal.status}>
            {proposal.status === 'applied' && <CheckCircleIcon size={16} />}
            {agentStatusLabels[proposal.status]}
          </span>
        </div>
        <p>{proposal.summary}</p>
      </header>
      <div
        ref={scroll}
        className="agent-preview-scroll"
        onScroll={event => {
          if (restore.current === null) position.scrollTop = event.currentTarget.scrollTop;
        }}
      >
        <AgentProposalSummary proposal={proposal} />
        <AgentPreview
          proposal={proposal}
          position={position}
          onReadyChange={props.onReady}
          onFailure={props.onFailure}
          onMediaFailureChange={setMediaFailed}
        />
      </div>
      <footer className="agent-preview-actions">
        <p role="status" aria-live="polite">
          {proposal.status === 'applied'
            ? '修改已应用，可以继续阅读文章。'
            : pending
              ? blocked || '确认后将应用整份提案'
              : agentStatusLabels[proposal.status]}
        </p>
        <AgentApproval
          status={proposal.status === 'executing' || props.applying ? 'verifying' : proposal.status}
          summary="确认这份提案"
          className="agent-review-confirmation"
          actions={
            <div className="agent-review-buttons">
              {['expired', 'conflict'].includes(proposal.status) && (
                <Button variant="ghost" onClick={props.onRegenerate}>
                  重新生成提案
                </Button>
              )}
              {pending ? (
                <>
                  {props.onRefine && (!proposal.action || proposal.action === 'content') && (
                    <Button
                      variant="ghost"
                      disabled={props.applying || proposal.status !== 'pending'}
                      onClick={props.onRefine}
                    >
                      继续调整
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    disabled={props.applying || proposal.status !== 'pending'}
                    onClick={props.onReject}
                  >
                    拒绝建议
                  </Button>
                  <Button variant="ghost" disabled={props.applying} onClick={props.onClose}>
                    暂不应用
                  </Button>
                  <Button
                    variant="primary"
                    className="min-w-20 whitespace-normal"
                    aria-label={props.applying ? '正在应用…' : approvalLabel}
                    disabled={!!blocked || proposal.status !== 'pending'}
                    onClick={props.onApply}
                  >
                    {props.applying ? '正在应用…' : action}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" onClick={props.onClose}>
                    返回对话
                  </Button>
                  {proposal.status === 'applied' && (
                    <Button variant="primary" className="min-w-20 whitespace-normal" onClick={props.onOpenDocument}>
                      查看文章
                    </Button>
                  )}
                </>
              )}
            </div>
          }
        />
      </footer>
    </section>
  );
}
