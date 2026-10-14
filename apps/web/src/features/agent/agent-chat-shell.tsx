import {
  ArrowsInIcon,
  ArrowsOutIcon,
  ClockCounterClockwiseIcon,
  PlusIcon,
  SparkleIcon,
  LockKeyIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useLayoutEffect } from 'react';
import { getMobileWindowInfo, subscribeMobileWindow } from '../../platform/mobile-window';
import { Button } from '../../ui/button';
import { SegmentedControl } from '../../ui/segmented-control';
import { affectedDocumentIds } from './agent-application-policy';
import { AgentComposer } from './agent-composer';
import { AgentConversation } from './agent-conversation';
import { AgentHistory } from './agent-history';
import { AgentReview } from './agent-review';
import type { AgentPanelController } from './use-agent-panel-controller';
import './agent-panel.css';

export function AgentChatShell({ controller: c }: { controller: AgentPanelController }) {
  const { props } = c;
  const {
    agent,
    snapshot,
    reviewChatOpen,
    setReviewChatOpen,
    reviewPositions,
    history,
    setHistory,
    expanded,
    setExpanded,
    setWidth,
    setPreviewId,
    highlightToken,
    openAppliedProposal,
    previewFailed,
    setPreviewFailed,
    previewReady,
    setPreviewReady,
    applying,
    unknownResult,
    present,
    closing,
    overlay,
    widthLimit,
    minimumWidth,
    visibleWidth,
    root,
    verifying,
    proposal,
    preview,
    refineProposal,
    approve,
    verifyReceipt,
    closeTop,
  } = c;
  useLayoutEffect(() => {
    if (!present || props.presentation !== 'mobile-main') return;
    const node = root.current;
    if (!node) return;
    const update = () => {
      const fold = getMobileWindowInfo()?.fold;
      const body = node.querySelector<HTMLElement>('.agent-body');
      const upper = fold && body ? fold.y - body.getBoundingClientRect().top : 0;
      const lower = fold ? node.getBoundingClientRect().bottom - fold.y - fold.height : 0;
      const tabletop =
        fold?.orientation === 'horizontal' &&
        (fold.separating || fold.occluding) &&
        upper >= 160 &&
        lower >= 200 &&
        document.documentElement.dataset.keyboard !== 'open';
      node.dataset.tabletop = String(Boolean(tabletop));
      node.style.setProperty('--mobile-thread-height', `${Math.max(0, upper)}px`);
    };
    update();
    const unsubscribe = subscribeMobileWindow(update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(node);
    const body = node.querySelector<HTMLElement>('.agent-body');
    if (body) observer?.observe(body);
    const mutation = new MutationObserver(update);
    mutation.observe(document.documentElement, { attributes: true, attributeFilter: ['data-keyboard'] });
    return () => {
      unsubscribe();
      observer?.disconnect();
      mutation.disconnect();
    };
  }, [present, props.presentation, root]);
  if (!present) return null;
  const mobileMain = props.presentation === 'mobile-main';
  const modal = overlay || (!mobileMain && expanded) || !!proposal;
  const currentIncluded = Boolean(
    props.currentDocumentId && c.contexts.some(context => context.documentId === props.currentDocumentId),
  );
  const bindingLabel = currentIncluded
    ? '当前文章已引用'
    : c.contexts.length
      ? `已引用 ${c.contexts.length} 份材料`
      : '未附加材料';
  return (
    <>
      {modal ? (
        <Button
          variant="ghost"
          size="sm"
          className={`agent-backdrop${closing ? ' agent-backdrop-closing' : ''}`}
          aria-label="关闭助手覆盖层"
          onClick={closeTop}
          disabled={closing}
        />
      ) : null}
      <aside
        ref={root}
        className={`agent-panel surface-chrome${mobileMain ? ' agent-panel-mobile-main' : ''}${modal ? ' agent-panel-overlay' : ''}${expanded || proposal ? ' agent-panel-expanded' : ''}${proposal ? ' agent-panel-reviewing' : ''}${closing ? ' agent-panel-closing' : ''}`}
        style={{ '--agent-width': `${visibleWidth}px` } as React.CSSProperties}
        role={modal ? 'dialog' : mobileMain ? 'region' : 'complementary'}
        aria-modal={modal || undefined}
        aria-label={mobileMain ? 'Agent' : '助手'}
        aria-hidden={closing || undefined}
        inert={closing || undefined}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation();
            closeTop();
          }
          if (modal && event.key === 'Tab') {
            const elements = Array.from(
              root.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"], summary',
              ) ?? [],
            ).filter(element => element.getClientRects().length > 0 && !element.closest('[inert]'));
            const first = elements[0];
            const last = elements.at(-1);
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        {!modal && !mobileMain ? (
          <div
            className="agent-resize focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            role="separator"
            tabIndex={0}
            aria-label="调整助手宽度"
            aria-orientation="vertical"
            aria-valuemin={minimumWidth}
            aria-valuemax={widthLimit}
            aria-valuenow={visibleWidth}
            onKeyDown={event => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                setWidth(value =>
                  Math.max(
                    minimumWidth,
                    Math.min(widthLimit, Math.min(value, widthLimit) + (event.key === 'ArrowLeft' ? 20 : -20)),
                  ),
                );
              }
            }}
            onPointerDown={event => {
              const start = event.clientX;
              const initial = visibleWidth;
              const handle = event.currentTarget;
              handle.setPointerCapture(event.pointerId);
              handle.onpointermove = move =>
                setWidth(Math.max(minimumWidth, Math.min(widthLimit, initial + start - move.clientX)));
              handle.onpointerup = () => {
                handle.onpointermove = null;
              };
            }}
          />
        ) : null}
        <header className="agent-header surface-glass-bar flex min-h-[56px] shrink-0 items-center gap-[2px] border-b border-subtle px-[12px] py-[8px] max-md:pt-[max(8px,env(safe-area-inset-top))]">
          <div className="agent-title flex min-w-0 flex-1 items-center gap-[10px] pr-[4px]">
            <span className="grid size-[32px] shrink-0 place-items-center rounded-lg bg-selected text-accent">
              <SparkleIcon size={18} />
            </span>
            <div className="min-w-0">
              <h2
                className="m-0 truncate text-sm leading-5 font-semibold"
                title={snapshot?.conversation.title ?? '新对话'}
              >
                {mobileMain ? 'Agent' : '智能助手'}
              </h2>
              <span
                className="agent-source-binding"
                title={`${snapshot?.conversation.title ?? '新对话'} · ${bindingLabel}`}
              >
                {snapshot?.conversation.title ?? '新对话'} · {bindingLabel}
              </span>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-[36px] shrink-0 p-[8px] pointer-coarse:size-[44px]"
            aria-label={history ? '返回对话' : '历史对话'}
            aria-pressed={history}
            disabled={!!applying}
            title="历史对话"
            onClick={() => {
              setHistory(value => !value);
            }}
          >
            <ClockCounterClockwiseIcon size={19} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-[36px] shrink-0 p-[8px] pointer-coarse:size-[44px]"
            aria-label="新建会话"
            disabled={!!applying}
            title="新建会话"
            onClick={() => {
              agent.setConversationId(null);
              setHistory(false);
            }}
          >
            <PlusIcon size={19} />
          </Button>
          {!mobileMain && (
            <Button
              variant="ghost"
              size="icon"
              className="size-[36px] shrink-0 p-[8px] pointer-coarse:size-[44px]"
              aria-label={expanded ? '收起宽阅读模式' : '展开宽阅读模式'}
              onClick={() => setExpanded(value => !value)}
            >
              {expanded ? <ArrowsInIcon size={19} /> : <ArrowsOutIcon size={19} />}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-[36px] shrink-0 p-[8px] pointer-coarse:size-[44px]"
            aria-label="关闭助手"
            onClick={props.onClose}
          >
            <XIcon size={19} />
          </Button>
        </header>
        {proposal && (
          <div className="agent-mobile-review-switch">
            <SegmentedControl
              label="助手工作区"
              className="w-full"
              value={reviewChatOpen ? 'chat' : 'preview'}
              items={[
                { value: 'preview', label: '修改预览' },
                { value: 'chat', label: '对话' },
              ]}
              onChange={value => setReviewChatOpen(value === 'chat')}
            />
          </div>
        )}
        {c.contexts.some(context => context.kind === 'selection' && context.documentId) ? (
          <div className="agent-selection-binding">
            <LockKeyIcon size={13} aria-hidden />
            <span>选区锁定：{c.contexts.find(context => context.kind === 'selection')?.text ?? '已冻结选中文字'}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const selection = c.contexts.find(context => context.kind === 'selection');
                if (selection) c.removeContext(selection);
              }}
            >
              释放
            </Button>
          </div>
        ) : null}
        <div
          className="agent-status shrink-0 border-b border-subtle bg-surface px-4 py-2 text-xs leading-relaxed text-muted empty:hidden"
          role="status"
          aria-live="polite"
        >
          {agent.connection}
        </div>
        {agent.error ? (
          <div
            className="agent-error shrink-0 bg-[var(--status-danger-surface)] px-4 py-3 text-sm text-danger [overflow-wrap:anywhere]"
            role="alert"
          >
            {agent.error}
          </div>
        ) : null}
        {unknownResult ? (
          <div
            className="agent-status shrink-0 border-b border-subtle bg-surface px-4 py-2 text-xs leading-relaxed text-muted empty:hidden"
            role="status"
          >
            修改结果待核实。
            <Button variant="ghost" disabled={verifying} onClick={() => void verifyReceipt()}>
              {verifying ? '正在核实…' : '核实修改结果'}
            </Button>
          </div>
        ) : null}
        <div className="agent-body relative flex min-h-0 flex-1">
          {history ? (
            <div className="agent-history-drawer" role="region" aria-label="历史对话">
              <AgentHistory
                agent={agent}
                onSelect={() => {
                  setHistory(false);
                  setPreviewId(null);
                }}
              />
            </div>
          ) : null}
          <div
            inert={history || undefined}
            className={`agent-workspace${proposal ? ` agent-workspace-review${reviewChatOpen ? ' with-chat' : ''}` : ''}`}
          >
            <div
              className={`agent-thread min-h-0 min-w-0 flex-col${!snapshot?.messages.length && !snapshot?.runs.length && !c.sendFeedback && !agent.loadingConversation ? ' agent-thread-empty' : ''}`}
            >
              <AgentConversation controller={c} />
              <AgentComposer controller={c} />
            </div>
            {proposal ? (
              <AgentReview
                key={proposal.id}
                proposal={proposal}
                preview={preview}
                position={reviewPositions.current.get(proposal.id)!}
                highlightToken={highlightToken}
                ready={previewReady}
                failed={previewFailed}
                applying={!!applying}
                unsaved={
                  !!props.currentDocumentId &&
                  affectedDocumentIds(proposal).includes(props.currentDocumentId) &&
                  !!props.saveStatus &&
                  props.saveStatus !== 'saved'
                }
                onRefine={() => refineProposal(proposal)}
                onClose={() => setPreviewId(null)}
                onReady={setPreviewReady}
                onFailure={() => setPreviewFailed(true)}
                onApply={() => void approve(proposal)}
                onReject={() =>
                  void agent.act(async () => {
                    await agent.decide(proposal, false);
                    await agent.refresh();
                  })
                }
                onRegenerate={() => c.regenerateProposal(proposal)}
                onOpenDocument={() => {
                  void openAppliedProposal(proposal);
                }}
              />
            ) : null}
          </div>
        </div>
      </aside>
    </>
  );
}
