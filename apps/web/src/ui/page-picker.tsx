import { Combobox, type ComboboxProps } from '@dontskb/ui/kit/combobox';

/** IDs identify pages; callers provide paths and the empty root option. */
export function PagePicker(props: ComboboxProps) {
  return <Combobox searchPlaceholder="搜索页面或路径…" {...props} />;
}
