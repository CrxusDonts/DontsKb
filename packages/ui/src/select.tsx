import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { SelectOption, SelectPanel, SelectTrigger } from './beui/select-surface';
import { Input } from './input';

type Option = { value: string; children: ReactNode; disabled?: boolean };
export type SelectProps = Readonly<{
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  renderIcon?: (value: string) => ReactNode;
  renderValue?: (value: string) => ReactNode;
  popupMinWidth?: number;
  disabled?: boolean;
  variant?: 'default' | 'ghost';
  className?: string;
  size?: 'md' | 'sm';
  id?: string;
  name?: string | undefined;
  'aria-label': string;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  searchable?: boolean;
  searchPlaceholder?: string;
}>;
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
}

/** BeUI selection adapted to application forms, keyboard navigation and dialog portals. */
export function Select({
  value,
  onValueChange,
  children,
  renderIcon,
  renderValue,
  popupMinWidth = 160,
  disabled = false,
  variant = 'default',
  className,
  size: controlSize = 'md',
  id,
  name,
  'aria-label': label,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  searchable = false,
  searchPlaceholder = '搜索选项…',
}: SelectProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const initialFocus = useRef<string | null>(null);
  const typed = useRef({ value: '', time: 0 });
  const options = Children.toArray(children)
    .filter(isValidElement<Option>)
    .map(option => option.props);
  const visible = options.filter(
    option => !query || textOf(option.children).toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const enabled = visible.filter(option => !option.disabled);
  const chosen = options.find(option => option.value === value);
  function close(returnFocus = true) {
    setOpen(false);
    setQuery('');
    if (returnFocus && trigger.current?.isConnected) trigger.current.focus();
  }
  function choose(next: string) {
    onValueChange(next);
    close();
  }
  function show(last = false) {
    const choices = options.filter(option => !option.disabled);
    initialFocus.current = last
      ? (choices.at(-1)?.value ?? null)
      : (choices.find(option => option.value === value)?.value ?? choices[0]?.value ?? null);
    setOpen(true);
  }
  function move(key: string, current?: string) {
    const index = enabled.findIndex(option => option.value === current);
    const next =
      key === 'Home'
        ? enabled[0]
        : key === 'End'
          ? enabled.at(-1)
          : enabled[(index + (key === 'ArrowUp' ? -1 : 1) + enabled.length) % enabled.length];
    if (next) {
      initialFocus.current = next.value;
      refs.current.get(next.value)?.focus();
      refs.current.get(next.value)?.scrollIntoView({ block: 'nearest' });
    }
  }
  function typeahead(key: string) {
    const now = Date.now();
    typed.current = { value: now - typed.current.time > 700 ? key : typed.current.value + key, time: now };
    const next = enabled.find(option =>
      textOf(option.children).toLocaleLowerCase().startsWith(typed.current.value.toLocaleLowerCase()),
    );
    if (next) {
      if (open) refs.current.get(next.value)?.focus();
      else {
        initialFocus.current = next.value;
        setOpen(true);
      }
    }
  }
  function keys(event: KeyboardEvent, current?: string) {
    if (event.nativeEvent.isComposing) return;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      move(event.key, current);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (current !== undefined) choose(current);
    } else if (event.key === 'Tab') {
      trigger.current?.focus();
      close(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeahead(event.key);
  }
  useLayoutEffect(() => {
    const anchor = trigger.current;
    const content = panel.current;
    if (!open || !anchor || !content) return;
    let active = true;
    let focused = false;
    const update = () => {
      void computePosition(anchor, content, {
        strategy: 'fixed',
        placement: 'bottom-start',
        middleware: [
          offset(6),
          flip({ padding: 12 }),
          shift({ padding: 12 }),
          size({
            padding: 12,
            apply({ availableWidth, availableHeight }) {
              if (active)
                Object.assign(content.style, {
                  width: `${Math.max(0, Math.min(Math.max(anchor.offsetWidth, popupMinWidth), availableWidth))}px`,
                  maxHeight: `${Math.max(0, Math.min(352, availableHeight))}px`,
                });
            },
          }),
        ],
      }).then(({ x, y }) => {
        if (!active) return;
        Object.assign(content.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
        if (!focused) {
          focused = true;
          if (searchable) search.current?.focus();
          else if (initialFocus.current !== null) refs.current.get(initialFocus.current)?.focus();
        }
      });
    };
    const cleanup = autoUpdate(anchor, content, update, {
      elementResize: typeof ResizeObserver !== 'undefined',
      layoutShift: typeof IntersectionObserver !== 'undefined',
    });
    return () => {
      active = false;
      cleanup();
    };
  }, [open, searchable, popupMinWidth]);
  useEffect(() => {
    if (!open) return;
    const pointer = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !trigger.current?.contains(event.target) &&
        !panel.current?.contains(event.target)
      )
        close(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', pointer);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', pointer);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  return (
    <>
      {name !== undefined && <input type="hidden" name={name} value={value} disabled={disabled} />}
      <SelectTrigger
        ref={trigger}
        id={id ?? `${uid}-trigger`}
        role="combobox"
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-haspopup="listbox"
        open={open}
        variant={variant}
        className={[controlSize === 'sm' ? 'min-h-8' : '', className].filter(Boolean).join(' ')}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (open) {
            keys(event, initialFocus.current ?? value);
            return;
          }
          if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
            event.preventDefault();
            if (!open) show(event.key === 'ArrowUp');
          } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeahead(event.key);
        }}
      >
        {renderValue ? renderValue(value) : (chosen?.children ?? value)}
      </SelectTrigger>
      {open &&
        createPortal(
          <SelectPanel ref={panel} style={{ position: 'fixed', visibility: 'hidden' }}>
            {searchable && (
              <div className="p-1">
                <Input
                  ref={search}
                  type="search"
                  aria-label={`搜索${label}`}
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      move(event.key === 'ArrowDown' ? 'Home' : 'End');
                    } else if (event.key === 'Enter') {
                      event.preventDefault();
                      if (enabled[0]) choose(enabled[0].value);
                    } else if (event.key === 'Tab') {
                      trigger.current?.focus();
                      close(false);
                    }
                  }}
                />
              </div>
            )}
            <div id={listId} role="listbox" aria-label={label}>
              {visible.map(option => (
                <SelectOption
                  key={option.value}
                  ref={node => {
                    if (node) refs.current.set(option.value, node);
                    else refs.current.delete(option.value);
                  }}
                  selected={option.value === value}
                  disabled={option.disabled ?? false}
                  onClick={() => choose(option.value)}
                  onKeyDown={event => keys(event, option.value)}
                >
                  {renderIcon?.(option.value)}
                  <span className="min-w-0 flex-1">{option.children}</span>
                </SelectOption>
              ))}
            </div>
            {!visible.length && (
              <p role="status" className="px-3 py-4 text-muted">
                没有匹配的选项
              </p>
            )}
          </SelectPanel>,
          trigger.current?.closest('dialog, [role="dialog"]') ?? document.body,
        )}
    </>
  );
}
