import { Select, type SelectProps } from './select';

export function Combobox(props: SelectProps) {
  return <Select {...props} searchable />;
}
