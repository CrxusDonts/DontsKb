import { FileText, MagnifyingGlass, SpinnerGap } from '@phosphor-icons/react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { SearchSnippet } from './search-snippet';
import {
  type DocumentSearchApi,
  type DocumentSearchResult,
  useDocumentSearch,
} from './use-document-search';

interface SearchDialogProps {
  open: boolean;
  query: string;
  api?: DocumentSearchApi | undefined;
  onOpen: () => void;
  onQueryChange: (query: string) => void;
  onClose: (options?: { clearQuery?: boolean }) => void;
  onOpenDocument: (documentId: string, blockId?: string) => void | Promise<void>;
}

const matchLabels = {
  title: '标题命中',
  tag: '标签命中',
  body: '正文命中',
} as const;

export function SearchDialog({
  open,
  query,
  api,
  onOpen,
  onQueryChange,
  onClose,
  onOpenDocument,
}: SearchDialogProps) {
  const titleId = `${useId().replaceAll(':', '')}-search-title`;
  const listboxId = `${titleId}-results`;
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const compositionRef = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const search = useDocumentSearch(open && !isComposing ? query : '', api);

  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      inputRef.current?.focus();
    } else if (!open && wasOpenRef.current) {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || compositionRef.current) {
        return;
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLocaleLowerCase() === 'k') {
        event.preventDefault();
        if (open) {
          inputRef.current?.focus();
        } else {
          onOpen();
        }
        return;
      }
      if (open && event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [onClose, onOpen, open]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query]);

  useEffect(() => {
    setActiveIndex((current) => current < search.items.length ? current : -1);
  }, [search.items.length]);

  useEffect(() => {
    if (activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [activeIndex]);

  const openResult = (item: DocumentSearchResult) => {
    onClose({ clearQuery: false });
    void onOpenDocument(item.documentId, item.sourceBlockId ?? undefined);
  };

  const onDialogKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') {
      return;
    }
    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [tabindex]',
    ) ?? []).filter((element) => element.tabIndex >= 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isComposing || event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (search.items.length === 0) {
        return;
      }
      event.preventDefault();
      setActiveIndex((current) => {
        if (current < 0) {
          return event.key === 'ArrowDown' ? 0 : search.items.length - 1;
        }
        return event.key === 'ArrowDown'
          ? (current + 1) % search.items.length
          : (current - 1 + search.items.length) % search.items.length;
      });
      return;
    }
    if (event.key === 'Enter' && activeIndex >= 0) {
      const item = search.items[activeIndex];
      if (item !== undefined) {
        event.preventDefault();
        openResult(item);
      }
    }
  };

  if (!open) {
    return null;
  }

  const activeOptionId = activeIndex < 0
    ? undefined
    : `${listboxId}-option-${activeIndex}`;
  const hasQuery = search.normalizedQuery.length > 0;

  return (
    <div
      className="search-dialog-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        ref={dialogRef}
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onDialogKeyDown}
      >
        <header className="search-dialog-heading">
          <div>
            <div className="search-dialog-kicker">Workspace search</div>
            <h2 id={titleId}>搜索知识库</h2>
          </div>
          <button
            className="search-dialog-close"
            type="button"
            aria-label="关闭搜索"
            onClick={() => onClose()}
          >
            Esc
          </button>
        </header>

        <div className="search-dialog-input">
          <MagnifyingGlass aria-hidden="true" size={18} />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="搜索页面"
            aria-autocomplete="list"
            aria-expanded={search.items.length > 0}
            aria-controls={search.items.length > 0 ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            aria-busy={search.isPending || search.isLoadingMore}
            autoComplete="off"
            value={query}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
            onKeyDown={onInputKeyDown}
            onCompositionStart={() => {
              compositionRef.current = true;
              setIsComposing(true);
            }}
            onCompositionEnd={() => {
              compositionRef.current = false;
              setIsComposing(false);
            }}
          />
        </div>

        <div className="search-dialog-body">
          {!hasQuery ? (
            <p className="search-dialog-hint">输入标题、标签或正文关键词。</p>
          ) : search.isPending ? (
            <p className="search-dialog-status" role="status">
              <SpinnerGap aria-hidden="true" size={17} />
              正在搜索…
            </p>
          ) : search.error !== null && search.items.length === 0 ? (
            <div className="search-dialog-error" role="alert">
              <p>搜索暂时不可用。</p>
              <button
                type="button"
                aria-label="重试搜索"
                onClick={() => {
                  inputRef.current?.focus();
                  search.retry();
                }}
              >
                重试
              </button>
            </div>
          ) : search.items.length === 0 ? (
            <p className="search-dialog-empty">没有找到相关页面。</p>
          ) : (
            <>
              <div className="search-results" id={listboxId} role="listbox" aria-label="搜索结果">
                {search.items.map((item, index) => (
                  <button
                    ref={(element) => {
                      optionRefs.current[index] = element;
                    }}
                    className="search-result"
                    id={`${listboxId}-option-${index}`}
                    key={item.documentId}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === activeIndex}
                    onPointerDown={(event) => event.preventDefault()}
                    onPointerMove={() => setActiveIndex(index)}
                    onClick={() => openResult(item)}
                  >
                    <span className="search-result-icon">
                      <FileText aria-hidden="true" size={18} />
                    </span>
                    <span className="search-result-copy">
                      <span className="search-result-title">
                        <SearchSnippet text={item.title} query={search.normalizedQuery} />
                      </span>
                      <span className="search-result-snippet">
                        <SearchSnippet text={item.snippet} query={search.normalizedQuery} />
                      </span>
                    </span>
                    <span className="search-result-match">{matchLabels[item.matchedBy]}</span>
                  </button>
                ))}
              </div>
              {search.error === null ? null : (
                <div className="search-dialog-error" role="alert">
                  <p>无法加载更多结果。</p>
                  <button
                    type="button"
                    aria-label="重试搜索"
                    onClick={() => {
                      inputRef.current?.focus();
                      search.retry();
                    }}
                  >
                    重试
                  </button>
                </div>
              )}
              {!search.hasMore ? null : (
                <button
                  className="search-load-more"
                  type="button"
                  disabled={search.isLoadingMore}
                  onClick={() => {
                    inputRef.current?.focus();
                    search.loadMore();
                  }}
                >
                  {search.isLoadingMore ? '正在加载…' : '更多结果'}
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
