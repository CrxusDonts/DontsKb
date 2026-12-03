'use client';

import * as React from 'react';
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon } from 'lucide-react';

import { cn } from './utils';

type TreeNode = { name: string; value?: string; children?: TreeNode[]; status?: 'added' | 'modified' | 'deleted' };

type FileTreeProps = Omit<React.ComponentProps<'div'>, 'onSelect'> & {
  tree: TreeNode[];
  /** Selected file path, e.g. "src/lib/tax.ts". */
  selected?: string;
  onSelect?: (path: string) => void;
  defaultExpanded?: string[];
};

const STATUS = { added: 'text-success', modified: 'text-warning', deleted: 'text-destructive line-through' };
const MARK = { added: 'A', modified: 'M', deleted: 'D' };

/** The files an agent touched, as a tree: folders expand, changed files carry A/M/D marks, and keyboard arrows walk it. */
function FileTree({ tree, selected, onSelect, defaultExpanded = [], className, ...props }: FileTreeProps) {
  const [open, setOpen] = React.useState(() => new Set(defaultExpanded));
  const toggle = (path: string) =>
    setOpen(current => {
      const next = new Set(current);
      if (current.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const render = (nodes: TreeNode[], base: string, depth: number): React.ReactNode =>
    nodes.map(n => {
      const path = base ? `${base}/${n.name}` : n.name;
      const folder = !!n.children;
      const isOpen = open.has(path);
      return (
        <li
          key={path}
          role="treeitem"
          aria-expanded={folder ? isOpen : undefined}
          aria-selected={selected === (n.value ?? path)}
        >
          <button
            type="button"
            title={n.value ?? path}
            onClick={() => (folder ? toggle(path) : onSelect?.(n.value ?? path))}
            className={cn(
              'flex h-7 pointer-coarse:min-h-11 w-full items-center gap-1.5 rounded-md pe-2 text-left font-mono text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
              selected === (n.value ?? path) && 'bg-accent text-accent-foreground',
            )}
            style={{ paddingInlineStart: 6 + Math.min(depth, 5) * 14 }}
          >
            {folder ? (
              <ChevronRightIcon
                className={cn(
                  'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-cue',
                  isOpen && 'rotate-90',
                )}
              />
            ) : (
              <span aria-hidden className="w-3.5 shrink-0" />
            )}
            {folder ? (
              isOpen ? (
                <FolderOpenIcon className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
              )
            ) : (
              <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className={cn('min-w-0 truncate', n.status && STATUS[n.status])}>{n.name}</span>
            {n.status && (
              <span className={cn('ms-auto text-[0.625rem] font-semibold', STATUS[n.status].split(' ')[0])}>
                {MARK[n.status]}
              </span>
            )}
          </button>
          {folder && isOpen && (
            <ul role="group" className="m-0 list-none p-0">
              {render(n.children!, path, depth + 1)}
            </ul>
          )}
        </li>
      );
    });

  return (
    <div data-slot="file-tree" className={cn('rounded-xl border border-border bg-card p-1.5', className)} {...props}>
      <ul
        role="tree"
        className="m-0 list-none p-0"
        aria-label="文件"
        onKeyDown={event => {
          const row =
            event.target instanceof HTMLButtonElement ? event.target.closest<HTMLElement>('[role=treeitem]') : null;
          if (!row) return;
          const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
          const i = rows.indexOf(row);
          const expanded = row.getAttribute('aria-expanded');
          let target: HTMLElement | undefined | null;
          if (event.key === 'ArrowDown') target = rows[Math.min(rows.length - 1, i + 1)];
          else if (event.key === 'ArrowUp') target = rows[Math.max(0, i - 1)];
          else if (event.key === 'Home') target = rows[0];
          else if (event.key === 'End') target = rows.at(-1);
          else if (event.key === 'ArrowLeft' && expanded !== 'true')
            target = row.parentElement?.closest('[role=treeitem]');
          else if (event.key === 'ArrowRight' && expanded === 'true') target = rows[i + 1];
          else if (
            (event.key === 'ArrowLeft' && expanded === 'true') ||
            (event.key === 'ArrowRight' && expanded === 'false')
          )
            row.querySelector('button')?.click();
          else return;
          event.preventDefault();
          target?.querySelector('button')?.focus();
        }}
      >
        {render(tree, '', 0)}
      </ul>
    </div>
  );
}

export { FileTree };
export type { FileTreeProps, TreeNode };
