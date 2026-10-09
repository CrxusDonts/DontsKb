import { Children, isValidElement, type ReactNode } from 'react';
import { ComboboxContent } from './beui/combobox/content';
import { Combobox as BeCombobox } from './beui/combobox/context';
import { ComboboxEmpty, ComboboxItem, ComboboxList } from './beui/combobox/list';
import { ComboboxInput, ComboboxTrigger } from './beui/combobox/trigger';
import type { SelectProps } from './select';

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
}
export function Combobox(props: SelectProps & { showSearchIcon?: boolean }) {
  const options = Children.toArray(props.children)
    .filter(isValidElement<{ value: string; children: ReactNode; disabled?: boolean }>)
    .map(option => option.props);
  const selected = options.find(option => option.value === props.value);
  return (
    <BeCombobox
      value={props.value}
      onValueChange={props.onValueChange}
      disabled={props.disabled ?? false}
      className={props.className ?? ''}
    >
      {props.name ? <input type="hidden" name={props.name} value={props.value} disabled={props.disabled} /> : null}
      <ComboboxTrigger
        className={`min-h-10 rounded-lg border border-solid border-subtle bg-panel px-3 text-sm focus-within:outline-2 focus-within:outline-focus ${props.size === 'sm' ? 'min-h-8 px-1.5 gap-1' : ''} ${props.variant === 'ghost' ? 'border-transparent bg-transparent' : ''}`}
      >
        {props.renderIcon?.(props.value)}
        <ComboboxInput
          showSearchIcon={props.showSearchIcon ?? true}
          className={props.size === 'sm' ? 'h-8 text-xs' : ''}
          id={props.id}
          aria-label={props['aria-label']}
          aria-describedby={props['aria-describedby']}
          aria-invalid={props['aria-invalid']}
          displayValue={selected ? textOf(selected.children) : props.value}
          placeholder={props.searchPlaceholder ?? '搜索选项…'}
        />
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxList ariaLabel={props['aria-label'] ? `${props['aria-label']}候选项` : '候选项'}>
          {options.map(option => (
            <ComboboxItem
              key={option.value}
              value={option.value}
              textValue={textOf(option.children)}
              disabled={option.disabled ?? false}
            >
              {option.children}
            </ComboboxItem>
          ))}
          <ComboboxEmpty>没有匹配的选项</ComboboxEmpty>
        </ComboboxList>
      </ComboboxContent>
    </BeCombobox>
  );
}
