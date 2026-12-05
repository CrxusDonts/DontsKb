import { isImeComposing } from '@dontskb/editor/browser/ime';

export interface NativeSelectOption {
  value: string;
  label: string;
}

export interface NativeSelectOptions {
  ariaLabel: string;
  className?: string;
  onChange: (value: string) => void;
}

export interface NativeSelectController {
  readonly trigger: HTMLButtonElement;
  setOptions(options: readonly NativeSelectOption[], value: string): void;
  setValue(value: string): void;
  getValue(): string;
  setHidden(hidden: boolean): void;
  setDisabled(disabled: boolean): void;
  close(restoreFocus?: boolean): void;
  destroy(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
let nextMenuId = 0;
let activeCloser: (() => void) | undefined;

function createSvg(className: string, pathData: string, strokeWidth: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

export function createNativeSelect({ ariaLabel, className, onChange }: NativeSelectOptions): NativeSelectController {
  const menuId = `native-select-menu-${++nextMenuId}`;
  let options: NativeSelectOption[] = [];
  let currentValue = '';
  let highlightedIndex = 0;
  let open = false;
  let destroyed = false;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = className ? `native-select-trigger ${className}` : 'native-select-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', menuId);
  trigger.setAttribute('aria-label', ariaLabel);

  const labelEl = document.createElement('span');
  labelEl.className = 'native-select-value';
  const chevron = createSvg('native-select-chevron', 'M4 6l4 4 4-4', '1.6');
  trigger.append(labelEl, chevron);

  const menu = document.createElement('div');
  menu.id = menuId;
  menu.className = 'native-select-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', ariaLabel);
  menu.hidden = true;

  function syncTriggerLabel(): void {
    const matched = options.find(option => option.value === currentValue);
    labelEl.textContent = matched?.label ?? (currentValue || '');
    trigger.dataset.value = currentValue;
  }

  function optionButtons(): HTMLButtonElement[] {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
  }

  function setHighlight(index: number, focusOption = false): void {
    const buttons = optionButtons();
    if (!buttons.length) return;
    highlightedIndex = ((index % buttons.length) + buttons.length) % buttons.length;
    buttons.forEach((btn, idx) => {
      const isHighlighted = idx === highlightedIndex;
      btn.toggleAttribute('data-highlighted', isHighlighted);
      btn.tabIndex = isHighlighted ? 0 : -1;
    });
    const active = buttons[highlightedIndex];
    if (active) {
      if (focusOption) active.focus({ preventScroll: true });
      active.scrollIntoView?.({ block: 'nearest' });
    }
  }

  function positionMenu(): void {
    if (!open || destroyed) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const maxAllowedWidth = Math.max(120, window.innerWidth - margin * 2);
    menu.style.minWidth = `${Math.min(Math.max(rect.width, 148), maxAllowedWidth)}px`;
    menu.style.maxWidth = `${maxAllowedWidth}px`;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const menuHeight = Math.min(menu.scrollHeight || 240, 280);
    const placeAbove = spaceBelow < Math.min(menuHeight, 180) && spaceAbove > spaceBelow;
    const availableHeight = Math.max(88, Math.min(280, placeAbove ? spaceAbove : spaceBelow));
    menu.style.maxHeight = `${availableHeight}px`;
    const renderedHeight = Math.min(menu.offsetHeight || menuHeight, availableHeight);
    const top = placeAbove ? Math.max(margin, rect.top - gap - renderedHeight) : rect.bottom + gap;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - menu.offsetWidth - margin));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  function renderOptions(): void {
    menu.replaceChildren();
    options.forEach((option, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'native-select-option';
      btn.setAttribute('role', 'option');
      btn.dataset.value = option.value;
      const selected = option.value === currentValue;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = -1;

      const text = document.createElement('span');
      text.className = 'native-select-option-label';
      text.textContent = option.label;
      const check = createSvg('native-select-check', 'M3.5 8.5L6.5 11.5L12.5 4.5', '2');
      btn.append(text, check);

      btn.addEventListener('pointermove', () => setHighlight(index));
      btn.addEventListener('pointerdown', event => event.preventDefault());
      btn.addEventListener('click', () => choose(option.value));
      menu.append(btn);
    });
  }

  function choose(value: string): void {
    const changed = value !== currentValue;
    currentValue = value;
    syncTriggerLabel();
    close(true);
    if (changed) onChange(value);
  }

  const onDocumentPointerDown = (event: PointerEvent) => {
    if (event.target instanceof Node && !trigger.contains(event.target) && !menu.contains(event.target)) {
      close(false);
    }
  };

  const onWindowScroll = (event: Event) => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    positionMenu();
  };

  const onWindowResize = () => positionMenu();

  function openMenu(initialDelta?: -1 | 1): void {
    if (destroyed || trigger.disabled || trigger.hidden || open) return;
    if (activeCloser && activeCloser !== closeCurrent) activeCloser();
    open = true;
    activeCloser = closeCurrent;
    renderOptions();
    if (!menu.isConnected) document.body.append(menu);
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    const selectedIndex = Math.max(
      0,
      options.findIndex(option => option.value === currentValue),
    );
    const startIndex =
      initialDelta && options.length > 0
        ? (selectedIndex + initialDelta + options.length) % options.length
        : selectedIndex;
    positionMenu();
    setHighlight(startIndex, true);
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    window.addEventListener('scroll', onWindowScroll, true);
    window.addEventListener('resize', onWindowResize);
  }

  function close(restoreFocus = false): void {
    if (!open) return;
    open = false;
    if (activeCloser === closeCurrent) activeCloser = undefined;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    window.removeEventListener('scroll', onWindowScroll, true);
    window.removeEventListener('resize', onWindowResize);
    if (restoreFocus && !destroyed && trigger.isConnected && !trigger.hidden && !trigger.disabled) {
      trigger.focus({ preventScroll: true });
    }
  }

  const closeCurrent = () => close(false);

  trigger.addEventListener('pointerdown', event => {
    if (event.button === 0) event.stopPropagation();
  });

  trigger.addEventListener('click', event => {
    event.stopPropagation();
    if (open) close(true);
    else openMenu();
  });

  trigger.addEventListener('keydown', event => {
    if (isImeComposing(event)) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) openMenu();
      else setHighlight(highlightedIndex + 1, true);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) openMenu();
      else setHighlight(highlightedIndex - 1, true);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      if (open) {
        const active = options[highlightedIndex];
        if (active) choose(active.value);
      } else {
        openMenu();
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  });

  menu.addEventListener('keydown', event => {
    if (isImeComposing(event)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      setHighlight(highlightedIndex + 1, true);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setHighlight(highlightedIndex - 1, true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      setHighlight(0, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      setHighlight(options.length - 1, true);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      const active = options[highlightedIndex];
      if (active) choose(active.value);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const needle = event.key.toLocaleLowerCase();
      const total = options.length;
      for (let offset = 1; offset <= total; offset++) {
        const candidateIndex = (highlightedIndex + offset) % total;
        const candidate = options[candidateIndex];
        if (
          candidate &&
          (candidate.label.toLocaleLowerCase().startsWith(needle) ||
            candidate.value.toLocaleLowerCase().startsWith(needle))
        ) {
          event.preventDefault();
          event.stopPropagation();
          setHighlight(candidateIndex, true);
          break;
        }
      }
    }
  });

  return {
    trigger,
    setOptions(nextOptions, value) {
      options = nextOptions.map(item => ({ value: item.value, label: item.label }));
      currentValue = value;
      syncTriggerLabel();
      if (open) {
        renderOptions();
        positionMenu();
        const selectedIndex = Math.max(
          0,
          options.findIndex(option => option.value === currentValue),
        );
        setHighlight(selectedIndex, false);
      }
    },
    setValue(value) {
      currentValue = value;
      syncTriggerLabel();
      if (open) renderOptions();
    },
    getValue() {
      return currentValue;
    },
    setHidden(hidden) {
      trigger.hidden = hidden;
      if (hidden) close(false);
    },
    setDisabled(disabled) {
      trigger.disabled = disabled;
      if (disabled) close(false);
    },
    close,
    destroy() {
      destroyed = true;
      close(false);
      menu.remove();
    },
  };
}
