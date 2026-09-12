import { Mark } from '@tiptap/core';
export const EDITOR_COLORS = [
  { name: '灰色', text: '#66645f', background: '#e8e6e1' },
  { name: '红色', text: '#a52f36', background: '#f8dfe0' },
  { name: '橙色', text: '#975112', background: '#fae8cf' },
  { name: '绿色', text: '#326b46', background: '#dcecdf' },
  { name: '蓝色', text: '#245ea8', background: '#dce9fa' },
  { name: '紫色', text: '#7945a0', background: '#eddff5' },
] as const;
export function isEditorColor(value: unknown, background = false): boolean {
  return EDITOR_COLORS.some(color => (background ? color.background : color.text) === value);
}
export function validateColorMark(type: string, attrs?: Record<string, unknown>): void {
  if (type === 'textColor' && !isEditorColor(attrs?.color)) throw new Error('Invalid text color.');
  if (type === 'highlight' && attrs?.color != null && !isEditorColor(attrs.color, true))
    throw new Error('Invalid highlight color.');
}
export const TextColor = Mark.create({
  name: 'textColor',
  addAttributes() {
    return { color: { default: null } };
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-text-color]',
        getAttrs: element => {
          const color = element.getAttribute('data-text-color');
          return isEditorColor(color) ? { color } : false;
        },
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    const color = HTMLAttributes.color as string;
    return ['span', { 'data-text-color': color, style: `color: ${color}` }, 0];
  },
});
