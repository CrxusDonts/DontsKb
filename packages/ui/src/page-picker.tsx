import { Combobox } from './combobox';
import type { SelectProps } from './select';

/** IDs identify pages; callers provide full paths for ambiguous titles and a root option. */
export function PagePicker(props: SelectProps) {
  return <Combobox searchPlaceholder="搜索页面或路径…" {...props} />;
}
