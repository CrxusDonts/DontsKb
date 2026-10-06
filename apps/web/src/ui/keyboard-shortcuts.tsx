import { DialogFrame } from './dialog';
import { XIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef } from 'react';
import { Button } from './button';

const shortcutGroups = [
  {
    title: '写作',
    shortcuts: [
      ['⌘ / Ctrl + B', '加粗'],
      ['⌘ / Ctrl + I', '斜体'],
      ['⌘ / Ctrl + U', '下划线'],
      ['⌘ / Ctrl + Shift + S', '删除线'],
      ['⌘ / Ctrl + E', '行内代码'],
      ['⌘ / Ctrl + Shift + H', '高亮'],
      ['⌘ / Ctrl + Z', '撤销'],
      ['⌘ / Ctrl + Shift + Z', '重做'],
      ['⌘ / Ctrl + F', '在正文中查找替换'],
      ['/', '打开插入菜单'],
      ['[[', '链接工作区页面'],
      ['⌘ / Ctrl + A', '逐级全选：当前块 → 父块 → 正文'],
    ],
  },
  {
    title: '块操作',
    shortcuts: [
      ['Escape', '切换当前块选择 / 返回文字编辑'],
      ['Shift + ↑ / ↓', '块选择中扩展选区'],
      ['⌘ / Ctrl + Shift + ↑ / ↓', '向上 / 向下移动块'],
      ['Tab / Shift + Tab', '增加 / 减少块缩进（表格与代码块除外）'],
      ['⌘ / Ctrl + Enter', '退出代码块'],
    ],
  },
  {
    title: '导航',
    shortcuts: [
      ['⌘ / Ctrl + K', '打开页面搜索'],
      ['⌘ / Ctrl + /', '打开快捷键帮助'],
      ['↑ / ↓', '在页面树、搜索或插入菜单中选择'],
      ['← / →', '在页面树中折叠 / 展开'],
      ['Enter', '打开选中页面或应用菜单命令'],
      ['F6 / Shift + F6', '切换页面树、正文与打开的辅助面板'],
      ['Tab / Shift + Tab', '移动界面焦点'],
      ['Escape', '关闭当前弹层'],
    ],
  },
] as const;

/** Global Cmd/Ctrl+/ and the visible help entry are owned by the workspace shell. */
export function KeyboardShortcutsDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const composingKey = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <DialogFrame
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="m-auto box-border max-h-[calc(100dvh-2rem)] w-[min(52rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-solid border-subtle bg-raised p-5 font-ui text-foreground shadow-[var(--shadow-overlay)] backdrop:bg-[var(--overlay-scrim)] sm:p-7"
      onCancel={event => {
        event.preventDefault();
        if (!composingKey.current) onClose();
      }}
      onKeyDown={event => {
        composingKey.current = event.nativeEvent.isComposing;
        if (composingKey.current) return;
        event.stopPropagation();
      }}
    >
      <header className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 id={titleId} className="m-0 text-xl font-semibold">
            快捷键
          </h2>
          <p id={descriptionId} className="mt-2 mb-0 text-sm leading-6 text-muted">
            快捷键会根据当前焦点与块类型生效。
          </p>
        </div>
        <Button
          ref={closeButton}
          type="button"
          variant="ghost"
          size="icon"
          aria-label="关闭快捷键帮助"
          onClick={onClose}
        >
          <XIcon aria-hidden size={18} />
        </Button>
      </header>
      <div className="grid gap-6 md:grid-cols-2">
        {shortcutGroups.map(group => (
          <section
            key={group.title}
            aria-label={group.title}
            className={group.title === '写作' ? 'md:row-span-2' : undefined}
          >
            <h3 className="mt-0 mb-2 text-sm font-semibold text-foreground">{group.title}</h3>
            <dl className="m-0 grid gap-1">
              {group.shortcuts.map(([keys, action]) => (
                <div
                  key={action}
                  className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 rounded-lg px-2 py-2 odd:bg-hover"
                >
                  <dt className="text-sm leading-6">{action}</dt>
                  <dd className="m-0 text-right">
                    <kbd className="font-ui text-xs leading-6 text-muted">{keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </DialogFrame>
  );
}
