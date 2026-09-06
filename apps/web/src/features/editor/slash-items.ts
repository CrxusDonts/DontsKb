export type SlashItemId =
  | 'paragraph'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'bullet-list'
  | 'ordered-list'
  | 'task-list'
  | 'quote'
  | 'callout'
  | 'code-block'
  | 'divider'
  | 'image'
  | 'attachment';

export interface SlashItem {
  id: SlashItemId;
  label: string;
  description: string;
  keywords: readonly string[];
  category: SlashItemCategory;
}

export type SlashItemCategory = 'text' | 'list' | 'advanced' | 'media';

export const slashItemCategoryLabels: Record<SlashItemCategory, string> = {
  text: '文本',
  list: '列表',
  advanced: '高级块',
  media: '媒体',
};

export const slashItems: readonly SlashItem[] = [
  { id: 'paragraph', label: 'Text', description: 'Plain paragraph', keywords: ['paragraph', 'text', 'p', '正文', '文本'], category: 'text' },
  { id: 'heading-1', label: 'Heading 1', description: 'Large section heading', keywords: ['heading 1', 'h1', 'title', '标题1', '一级标题'], category: 'text' },
  { id: 'heading-2', label: 'Heading 2', description: 'Medium section heading', keywords: ['heading 2', 'h2', 'subtitle', '标题2', '二级标题'], category: 'text' },
  { id: 'heading-3', label: 'Heading 3', description: 'Small section heading', keywords: ['heading 3', 'h3', '标题3', '三级标题'], category: 'text' },
  { id: 'bullet-list', label: 'Bulleted list', description: 'Unordered list', keywords: ['bullet list', 'unordered list', 'ul', '项目符号', '无序列表'], category: 'list' },
  { id: 'ordered-list', label: 'Numbered list', description: 'Ordered list', keywords: ['ordered list', 'numbered list', 'ol', '编号列表', '有序列表'], category: 'list' },
  { id: 'task-list', label: 'Task list', description: 'Track work with checkboxes', keywords: ['task list', 'todo', 'checklist', '代办', '待办', '任务'], category: 'list' },
  { id: 'quote', label: 'Quote', description: 'Emphasize a quotation', keywords: ['quote', 'blockquote', '引用', '引语'], category: 'advanced' },
  { id: 'callout', label: 'Callout', description: 'Emphasize a note or warning', keywords: ['callout', 'note', 'tip', 'warning', '提示', '提示块', '备注', '警告'], category: 'advanced' },
  { id: 'code-block', label: 'Code block', description: 'Monospace code block', keywords: ['code', 'code block', 'pre', '代码', '代码块'], category: 'advanced' },
  { id: 'divider', label: 'Divider', description: 'Separate sections', keywords: ['divider', 'horizontal rule', 'hr', '分隔线'], category: 'advanced' },
  { id: 'image', label: '图片', description: '上传并插入图片', keywords: ['image', 'picture', 'photo', '图片', '图像', '照片'], category: 'media' },
  { id: 'attachment', label: '附件', description: '上传并插入文件', keywords: ['attachment', 'file', '附件', '文件'], category: 'media' },
];

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize('NFKC').replace(/[\s_-]+/g, '');
}

function fuzzyIncludes(haystack: string, needle: string): boolean {
  if (needle.length === 0) {
    return true;
  }

  let needleIndex = 0;
  for (const character of haystack) {
    if (character === needle[needleIndex]) {
      needleIndex += 1;
      if (needleIndex === needle.length) {
        return true;
      }
    }
  }
  return false;
}

export function filterSlashItems(query: string): SlashItem[] {
  const normalizedQuery = normalize(query.trim());
  if (normalizedQuery.length === 0) {
    return [...slashItems];
  }

  return slashItems.filter((item) => {
    const searchValues = [item.id, item.label, ...item.keywords];
    const queryWords = query.trim().toLocaleLowerCase().normalize('NFKC').split(/[\s_-]+/).filter(Boolean);

    if (queryWords.length > 1) {
      const searchWords = searchValues.flatMap((value) => value.toLocaleLowerCase().normalize('NFKC').split(/[\s_-]+/));
      return queryWords.every((word) => searchWords.some((candidate) => candidate.startsWith(word)));
    }

    return searchValues.some((value) => fuzzyIncludes(normalize(value), normalizedQuery));
  });
}
