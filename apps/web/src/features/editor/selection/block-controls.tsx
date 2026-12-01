import {
  type BlockConversion,
  type BlockDirection,
  blockLink,
  isNodeRangeSelection,
  NodeRangeSelection,
  supportsBlockConversion,
} from '@dontskb/editor';
import { Button as MenuItem } from '@dontskb/ui/kit/button';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import type { Editor } from '@tiptap/react';
import { GripVertical, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { getPlatform } from '../../../platform/runtime';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { blockMenuIndex } from '../menus/block-menu-keyboard';
import { AskAgentContext } from './ask-agent-context';
import { useBlockDrag } from './block-drag';
import { EDITOR_AI_INTENTS, type EditorAiIntentId, getEditorAiIntent } from '@dontskb/editor/browser/editor-ai-intents';

type ProseMirrorNode = Editor['state']['doc'];

interface BlockTarget {
  node: ProseMirrorNode;
  pos: number;
}

interface BlockControlsProps {
  editor: Editor;
  documentId?: string | undefined;
  isComposing: () => boolean;
}

const minimumControlGutter = 12;
const maximumControlGutter = 72;

export function blockControlGutter(targetLeft: number, listLeft?: number): number {
  if (listLeft === undefined || !Number.isFinite(listLeft)) return minimumControlGutter;
  return Math.min(maximumControlGutter, Math.max(minimumControlGutter, targetLeft - listLeft + minimumControlGutter));
}

function targetControlGutter(editor: Editor, pos: number): number {
  const nodeDom = editor.view.nodeDOM(pos);
  const element = nodeDom instanceof HTMLElement ? nodeDom : nodeDom?.parentElement;
  if (!element) return minimumControlGutter;
  const targetLeft = element.getBoundingClientRect().left;
  const list = element.closest('li')?.parentElement;
  return blockControlGutter(targetLeft, list?.matches('ol, ul') ? list.getBoundingClientRect().left : undefined);
}

export type BlockAiAction = EditorAiIntentId | 'attach';

const NON_TEXT_AI_BLOCKS = new Set(['diagram', 'image', 'horizontalRule', 'asset']);

export function extractBlockAiText(editor: Editor, target: BlockTarget | null): string {
  if (!target || NON_TEXT_AI_BLOCKS.has(target.node.type.name)) return '';
  const end = Math.min(editor.state.doc.content.size, target.pos + target.node.nodeSize);
  if (target.pos >= end) return '';
  return editor.state.doc.textBetween(target.pos, end, '\n').trim();
}

interface BlockActionsMenuProps {
  anchorRef?: RefObject<HTMLButtonElement | null>;
  onDismiss?: () => void;
  canConvert: boolean;
  onInsert: (side: 'before' | 'after') => void;
  onCopyLink: (() => void) | undefined;
  onAskAgentDiagram?: (() => void) | undefined;
  onAskAgentBlock?: ((action: BlockAiAction) => void) | undefined;
  onMove: (direction: BlockDirection) => void;
  onIndent: () => void;
  onOutdent: () => void;
  onClose: () => void;
  onConvert: (type: BlockConversion, level?: 1 | 2 | 3) => void;
  onUnfold?: (() => void) | undefined;
  onDuplicate: () => void;
  onDelete: () => void;
}

function currentBlockTarget(editor: Editor): BlockTarget | null {
  const { selection } = editor.state;
  if (isNodeRangeSelection(selection)) {
    const node = editor.state.doc.nodeAt(selection.from);
    if (node?.attrs.blockId) return { node, pos: selection.from };
  }
  const selectedNode = (selection as typeof selection & { node?: ProseMirrorNode }).node;
  if (selectedNode?.attrs.blockId !== undefined) {
    return { node: selectedNode, pos: selection.from };
  }

  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.attrs.blockId !== undefined) {
      return { node, pos: $from.before(depth) };
    }
  }
  return null;
}

function currentTarget(editor: Editor, target: BlockTarget | null): BlockTarget | null {
  if (target !== null) {
    const currentNode = editor.state.doc.nodeAt(target.pos);
    if (currentNode !== null && currentNode.attrs.blockId === target.node.attrs.blockId) {
      return { node: currentNode, pos: target.pos };
    }
  }
  return currentBlockTarget(editor);
}

export function blockSupportsTypeConversion(node: ProseMirrorNode): boolean {
  return supportsBlockConversion(node);
}

export function BlockActionsMenu({
  anchorRef,
  onDismiss,
  canConvert,
  onInsert,
  onCopyLink,
  onAskAgentDiagram,
  onAskAgentBlock,
  onMove,
  onIndent,
  onOutdent,
  onClose,
  onConvert,
  onUnfold,
  onDuplicate,
  onDelete,
}: BlockActionsMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const anchor = anchorRef?.current;
    const menu = ref.current;
    if (!anchor || !menu) return;
    let active = true;
    const cleanup = autoUpdate(
      anchor,
      menu,
      () => {
        void computePosition(anchor, menu, {
          strategy: 'fixed',
          placement: 'bottom-start',
          middleware: [offset(4), flip({ padding: 8 }), shift({ padding: 8, crossAxis: true })],
        }).then(({ x, y }) => {
          if (!active) return;
          Object.assign(menu.style, { left: `${x}px`, top: `${y}px` });
          if (!menu.hasAttribute('data-positioned')) {
            menu.setAttribute('data-positioned', '');
            menu.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
          }
        });
      },
      { animationFrame: true },
    );
    return () => {
      active = false;
      cleanup();
    };
  }, [anchorRef]);

  useEffect(() => {
    if (!anchorRef) return;
    const dismissOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !ref.current?.contains(event.target) &&
        !anchorRef.current?.closest('.block-controls')?.contains(event.target)
      ) {
        (onDismiss ?? onClose)();
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [anchorRef, onClose, onDismiss]);
  useEffect(() => {
    const items = ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    items?.forEach((item, index) => {
      item.tabIndex = index === 0 ? 0 : -1;
    });
    if (!anchorRef) items?.[0]?.focus({ preventScroll: true });
  }, [anchorRef]);
  return (
    <div
      ref={ref}
      className="block-menu invisible fixed transition-none data-[positioned]:visible data-[positioned]:kb-content-enter inset-[0_auto_auto_0] z-40 box-border w-52 max-w-[calc(100vw-1rem)] max-h-[min(26rem,calc(100dvh-1rem))] overflow-y-auto overscroll-contain rounded-kb-card border-0 bg-kb-surface p-1.5 font-kb-ui text-kb-fg shadow-kb-overlay [&>button]:h-auto [&>button]:min-h-9 max-md:[&>button]:min-h-11 [&>button]:w-full [&>button]:justify-start [&>button]:rounded-kb-menu-item [&>button]:bg-transparent [&>button]:px-2.5 [&>button]:py-1.5 [&>button]:text-left [&>button]:text-[13px] [&>button:hover]:bg-kb-hover [&>button:focus-visible]:bg-kb-subtle"
      data-positioned={anchorRef ? undefined : ''}
      role="menu"
      aria-label="块操作菜单"
      onKeyDown={event => {
        if (isImeComposing(event)) return;
        if (event.key === 'Escape' || event.key === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
        const next = blockMenuIndex(
          event.key,
          items.indexOf(document.activeElement as HTMLButtonElement),
          items.length,
        );
        if (next !== null) {
          event.preventDefault();
          items.forEach((item, index) => {
            item.tabIndex = index === next ? 0 : -1;
          });
          items[next]?.focus();
        }
      }}
    >
      <MenuItem type="button" role="menuitem" onClick={() => onInsert('before')}>
        在上方插入块
      </MenuItem>
      <MenuItem type="button" role="menuitem" onClick={() => onInsert('after')}>
        在下方插入块
      </MenuItem>
      {onCopyLink ? (
        <MenuItem type="button" role="menuitem" onClick={onCopyLink}>
          复制块链接
        </MenuItem>
      ) : null}
      {onAskAgentDiagram && (
        <MenuItem type="button" role="menuitem" onClick={onAskAgentDiagram}>
          让 Agent 改图
        </MenuItem>
      )}
      {onAskAgentBlock ? (
        <>
          <div className="my-1 h-px bg-kb-line" role="separator" />
          <div className="flex items-center gap-1.5 px-2 py-1 text-[11.5px] font-medium text-kb-tint-fg">
            <Sparkles aria-hidden size={13} />让 AI 处理此块
          </div>
          {EDITOR_AI_INTENTS.map(intent => (
            <MenuItem key={intent.id} type="button" role="menuitem" onClick={() => onAskAgentBlock(intent.id)}>
              {intent.blockLabel ?? intent.label}
            </MenuItem>
          ))}
          <MenuItem type="button" role="menuitem" onClick={() => onAskAgentBlock('attach')}>
            加入 Agent 上下文
          </MenuItem>
          <div className="my-1 h-px bg-kb-line" role="separator" />
        </>
      ) : null}
      <MenuItem type="button" role="menuitem" onClick={() => onMove('up')}>
        上移块
      </MenuItem>
      <MenuItem type="button" role="menuitem" onClick={() => onMove('down')}>
        下移块
      </MenuItem>
      <MenuItem type="button" role="menuitem" onClick={onIndent}>
        增加缩进
      </MenuItem>
      <MenuItem type="button" role="menuitem" onClick={onOutdent}>
        减少缩进
      </MenuItem>
      {onUnfold ? (
        <MenuItem type="button" role="menuitem" onClick={onUnfold}>
          取消折叠，保留内容
        </MenuItem>
      ) : null}
      {canConvert ? (
        <>
          <div className="px-2 py-1 text-[11.5px] font-medium text-kb-fg-muted">转换为</div>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('paragraph')}>
            正文
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('heading', 1)}>
            一级标题
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('heading', 2)}>
            二级标题
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('heading', 3)}>
            三级标题
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('bulletList')}>
            无序列表
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('orderedList')}>
            有序列表
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('taskList')}>
            待办列表
          </MenuItem>
          <MenuItem type="button" role="menuitem" onClick={() => onConvert('blockquote')}>
            引用
          </MenuItem>
          <div className="my-1 h-px bg-kb-line" role="separator" />
        </>
      ) : null}
      <MenuItem type="button" role="menuitem" onClick={onDuplicate}>
        复制块
      </MenuItem>
      <MenuItem className="text-kb-danger" type="button" role="menuitem" onClick={onDelete}>
        <Trash2 aria-hidden size={15} />
        删除块
      </MenuItem>
    </div>
  );
}

export function BlockControls({ editor, documentId, isComposing }: BlockControlsProps) {
  const agent = useContext(AskAgentContext);
  const targetRef = useRef<BlockTarget | null>(null);
  const gripRef = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState('');
  const startDrag = useBlockDrag(editor, targetRef, isComposing);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTarget, setMenuTarget] = useState<BlockTarget | null>(null);
  const [controlGutter, setControlGutter] = useState(minimumControlGutter);
  const mobile = useSyncExternalStore(
    listen => {
      const query = window.matchMedia?.('(max-width: 767px)');
      query?.addEventListener('change', listen);
      return () => query?.removeEventListener('change', listen);
    },
    () => window.matchMedia?.('(max-width: 767px)').matches ?? false,
    () => false,
  );
  const [mobileTarget, setMobileTarget] = useState<HTMLElement | null>(null);
  const mobileControls = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => {
    if (menuOpen) editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', false));
    setMenuOpen(false);
    setMenuTarget(null);
  }, [editor, menuOpen]);

  useEffect(() => {
    if (!mobile) {
      setMobileTarget(null);
      return;
    }
    const content = editor.view.dom;
    let frame = 0;
    const show = () => {
      cancelAnimationFrame(frame);
      // ProseMirror finishes click selection after pointerup, including NodeViews.
      frame = requestAnimationFrame(() => {
        if (!editor.isEditable || isComposing()) return;
        const target = currentBlockTarget(editor);
        const node = target && editor.view.nodeDOM(target.pos);
        if (!(node instanceof HTMLElement)) return;
        targetRef.current = target;
        setMobileTarget(node);
      });
    };
    const dismiss = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.block-controls, .block-menu')) return;
      if (event.type === 'pointerdown' && content.contains(event.target as Node)) return;
      cancelAnimationFrame(frame);
      setMobileTarget(null);
      closeMenu();
    };
    content.addEventListener('pointerup', show);
    content.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', dismiss);
    return () => {
      cancelAnimationFrame(frame);
      content.removeEventListener('pointerup', show);
      content.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', dismiss);
    };
  }, [editor, mobile, isComposing, closeMenu]);

  useLayoutEffect(() => {
    const controls = mobileControls.current;
    if (!mobile || !mobileTarget || !controls) return;
    let active = true;
    const cleanup = autoUpdate(mobileTarget, controls, () => {
      void computePosition(mobileTarget, controls, {
        strategy: 'fixed',
        placement: 'top-end',
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (active) Object.assign(controls.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
      });
    });
    return () => {
      active = false;
      cleanup();
    };
  }, [mobile, mobileTarget]);

  const selectRange = () => {
    const target = currentTarget(editor, targetRef.current);
    if (!target) return false;
    const selection = editor.state.selection;
    if (!(isNodeRangeSelection(selection) && target.pos >= selection.from && target.pos < selection.to)) {
      editor.view.dispatch(
        editor.state.tr.setSelection(
          NodeRangeSelection.create(
            editor.state.doc,
            target.pos,
            target.pos + target.node.nodeSize,
            editor.state.doc.resolve(target.pos).depth,
          ),
        ),
      );
    }
    return true;
  };

  const runAction = (action: () => boolean) => {
    if (!editor.isEditable || isComposing() || !selectRange()) return;
    const changed = action();
    closeMenu();
    editor.view.focus();
    setMessage(changed ? '' : '此位置无法执行该操作');
    targetRef.current = null;
    if (mobile && changed) setMobileTarget(null);
  };
  const addBlock = () => runAction(() => editor.commands.insertSiblingBlock('after'));
  const diagram = menuTarget?.node;
  const canAskDiagram =
    !!agent?.askAgentDiagram &&
    !!documentId &&
    ((diagram?.type.name === 'diagram' && typeof diagram.attrs.sourceAssetId === 'string') ||
      (diagram?.type.name === 'codeBlock' && String(diagram.attrs.language).toLowerCase() === 'mermaid'));
  const canAskBlock = Boolean(agent?.askAgent && extractBlockAiText(editor, menuTarget).length > 0);
  async function askDiagram() {
    const target = currentTarget(editor, targetRef.current);
    const blockId = diagram?.attrs.blockId;
    if (!target || typeof blockId !== 'string' || target.node.attrs.blockId !== blockId || isComposing()) return;
    try {
      await agent?.askAgentDiagram?.(blockId);
      closeMenu();
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法准备这张图，请保存文章后重试。');
    }
  }
  const askBlock = (action: BlockAiAction) => {
    if (!agent?.askAgent || isComposing()) return;
    const target = currentTarget(editor, targetRef.current) ?? menuTarget;
    const text = extractBlockAiText(editor, target);
    if (!target || !text) return;
    const from = target.pos;
    const to = Math.min(editor.state.doc.content.size, target.pos + target.node.nodeSize);
    if (action === 'attach') {
      agent.askAgent({ text, from, to, autoSend: false });
    } else {
      agent.askAgent({ text, from, to, prompt: getEditorAiIntent(action).prompt, autoSend: true });
    }
    closeMenu();
    setMessage('');
  };
  const copyLink = async () => {
    const target = currentTarget(editor, targetRef.current);
    if (!target || !documentId) return;
    try {
      await navigator.clipboard.writeText(
        blockLink(documentId, target.node.attrs.blockId as string, getPlatform().apiOrigin),
      );
      closeMenu();
      gripRef.current?.focus();
      setMessage('块链接已复制');
    } catch {
      setMessage('无法复制链接，请检查浏览器剪贴板权限');
    }
  };

  const convertTo = (type: BlockConversion, level?: 1 | 2 | 3) =>
    runAction(() => editor.commands.convertSelectedBlocks(type, level));
  const duplicateBlock = () => runAction(() => editor.commands.duplicateSelectedBlocks());
  const deleteBlock = () => runAction(() => editor.commands.deleteSelectedBlocks());

  const toggleMenu = () => {
    if (!editor.isEditable || isComposing()) {
      return;
    }
    if (menuOpen) {
      closeMenu();
      return;
    }

    const target = currentTarget(editor, targetRef.current);
    if (target === null) {
      return;
    }
    targetRef.current = target;
    setMenuTarget(target);
    editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', true));
    setMenuOpen(true);
  };

  const controls = (
    <div
      className={`block-controls relative flex gap-px ${mobile ? 'rounded-kb-control border-0 bg-kb-surface p-1 shadow-kb-overlay' : 'pr-1 [translate:calc(-1*var(--block-control-gutter,12px))_0]'}`}
      style={{ '--block-control-gutter': `${controlGutter}px` } as React.CSSProperties}
    >
      <button
        className="block-control-button block-add md:max-[1180px]:hidden inline-grid size-6 max-md:size-11 cursor-pointer place-items-center rounded-kb-menu-item border-0 bg-transparent text-kb-fg-faint transition-[color,background-color,transform] duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-fg motion-safe:active:scale-95 pointer-coarse:size-11"
        type="button"
        aria-label="添加块"
        title="在下方添加块"
        onClick={addBlock}
      >
        <Plus aria-hidden size={16} />
      </button>
      <button
        ref={gripRef}
        className="block-control-button block-grip cursor-grab [[data-dragging=true]_&]:cursor-grabbing max-[719px]:size-11 inline-grid size-6 place-items-center rounded-kb-menu-item border-0 bg-transparent text-kb-fg-faint transition-[color,background-color,transform] duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-fg aria-expanded:bg-kb-subtle aria-expanded:text-kb-fg motion-safe:active:scale-95 pointer-coarse:size-11"
        type="button"
        aria-label="块操作"
        title="块操作；拖动可移动块"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        draggable={mobile || undefined}
        onDragStart={mobile ? event => startDrag(event.nativeEvent) : undefined}
        onClick={toggleMenu}
      >
        <GripVertical aria-hidden size={18} />
      </button>
      {message ? (
        <span
          className="block-action-status absolute top-[30px] left-0 w-max max-w-[220px] rounded-md border border-solid border-kb-line bg-kb-surface px-2 py-[5px] text-[13px]"
          role="status"
        >
          {message}
        </span>
      ) : null}
      {menuOpen
        ? createPortal(
            <BlockActionsMenu
              onUnfold={
                menuTarget?.node.type.name === 'details' || editor.isActive('details')
                  ? () =>
                      runAction(() =>
                        editor
                          .chain()
                          .setTextSelection((menuTarget?.pos ?? 0) + 2)
                          .unsetDetails()
                          .run(),
                      )
                  : undefined
              }
              anchorRef={gripRef}
              onDismiss={closeMenu}
              onInsert={side => runAction(() => editor.commands.insertSiblingBlock(side))}
              onCopyLink={documentId ? () => void copyLink() : undefined}
              onAskAgentDiagram={canAskDiagram ? () => void askDiagram() : undefined}
              onAskAgentBlock={canAskBlock ? askBlock : undefined}
              onMove={direction => runAction(() => editor.commands.moveSelectedBlocks(direction))}
              onIndent={() => runAction(() => editor.commands.indentSelectedBlocks())}
              onOutdent={() => runAction(() => editor.commands.outdentSelectedBlocks())}
              onClose={() => {
                closeMenu();
                gripRef.current?.focus();
              }}
              canConvert={menuTarget !== null && blockSupportsTypeConversion(menuTarget.node)}
              onConvert={convertTo}
              onDuplicate={duplicateBlock}
              onDelete={deleteBlock}
            />,
            document.body,
          )
        : null}
    </div>
  );
  return mobile ? (
    mobileTarget &&
      createPortal(
        <div
          ref={mobileControls}
          role="group"
          aria-label="当前块操作"
          className="fixed z-25"
          style={{ visibility: 'hidden' }}
        >
          {controls}
        </div>,
        document.body,
      )
  ) : (
    <DragHandle
      editor={editor}
      className="block-drag-handle z-25"
      nested
      onElementDragStart={startDrag}
      onNodeChange={({ node, pos }) => {
        targetRef.current = node === null ? null : { node, pos };
        setControlGutter(node === null ? minimumControlGutter : targetControlGutter(editor, pos));
        if (node === null) closeMenu();
      }}
    >
      {controls}
    </DragHandle>
  );
}
