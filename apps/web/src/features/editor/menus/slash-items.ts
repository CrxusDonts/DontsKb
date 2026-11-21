export type SlashItemId =
  | 'ask-ai'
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
  | 'mermaid'
  | 'diagram'
  | 'columns-2'
  | 'columns-3'
  | 'details'
  | 'table'
  | 'divider'
  | 'image'
  | 'attachment'
  | 'html';

export interface SlashItem {
  id: SlashItemId;
  label: string;
  description: string;
  keywords: readonly string[];
  category: SlashItemCategory;
  shortcut?: string;
}

export type SlashItemCategory = 'text' | 'list' | 'advanced' | 'media';

export const slashItemCategoryLabels: Record<SlashItemCategory, string> = {
  text: '文本',
  list: '列表',
  advanced: '高级块',
  media: '媒体',
};

export const slashItems: readonly SlashItem[] = [
  {
    id: 'paragraph',
    label: '正文',
    description: '普通段落',
    keywords: ['paragraph', 'text', 'p', 'zw', '正文', '文本'],
    category: 'text',
  },
  {
    id: 'heading-1',
    label: '一级标题',
    description: '用于主要章节',
    keywords: ['heading 1', 'h1', 'title', 'bt', 'bt1', 'yjbt', '标题1', '一级标题'],
    category: 'text',
    shortcut: '#',
  },
  {
    id: 'heading-2',
    label: '二级标题',
    description: '用于章节内的小节',
    keywords: ['heading 2', 'h2', 'subtitle', 'bt', 'bt2', 'ejbt', '标题2', '二级标题'],
    category: 'text',
    shortcut: '##',
  },
  {
    id: 'heading-3',
    label: '三级标题',
    description: '用于更细的段落层级',
    keywords: ['heading 3', 'h3', 'bt', 'bt3', 'sjbt', '标题3', '三级标题'],
    category: 'text',
    shortcut: '###',
  },
  {
    id: 'bullet-list',
    label: '无序列表',
    description: '使用项目符号排列内容',
    keywords: ['bullet list', 'bulleted list', 'unordered list', 'ul', 'lb', 'wxlb', '项目符号', '无序列表'],
    category: 'list',
    shortcut: '-',
  },
  {
    id: 'ordered-list',
    label: '有序列表',
    description: '按顺序排列内容',
    keywords: ['ordered list', 'numbered list', 'ol', 'lb', 'yxlb', '编号列表', '有序列表'],
    category: 'list',
    shortcut: '1.',
  },
  {
    id: 'task-list',
    label: '待办列表',
    description: '用复选框记录待办事项',
    keywords: ['task list', 'todo', 'checklist', 'db', 'dblb', 'lb', 'rw', '代办', '待办', '任务'],
    category: 'list',
    shortcut: '[]',
  },
  {
    id: 'ask-ai',
    label: '问 AI 写作',
    description: '调用 Agent 起草、续写或改写内容',
    keywords: ['ai', 'agent', 'ask', 'write', 'xz', 'wai', '问ai', 'AI写作', '写作', '续写', '助手'],
    category: 'advanced',
    shortcut: 'AI',
  },
  {
    id: 'quote',
    label: '引用',
    description: '引用一段文字',
    keywords: ['quote', 'blockquote', 'yy', '引用', '引语'],
    category: 'advanced',
    shortcut: '>',
  },
  {
    id: 'callout',
    label: '提示块',
    description: '突出提示或注意事项',
    keywords: ['callout', 'note', 'tip', 'warning', 'ts', 'tsk', '提示', '提示块', '备注', '警告'],
    category: 'advanced',
    shortcut: ':::',
  },
  {
    id: 'code-block',
    label: '代码块',
    description: '使用等宽字体编写代码',
    keywords: ['code', 'code block', 'pre', 'dm', 'dmk', '代码', '代码块'],
    category: 'advanced',
    shortcut: '```',
  },
  {
    id: 'mermaid',
    label: 'Mermaid 图表',
    description: '用代码绘制流程图与架构图',
    keywords: ['mermaid', 'lct', 'tb', '图表', '流程图'],
    category: 'advanced',
  },
  {
    id: 'columns-2',
    label: '双列排版',
    description: '将内容排列为两列',
    keywords: ['columns', 'fl', 'sl', '双列', '分栏'],
    category: 'advanced',
  },
  {
    id: 'columns-3',
    label: '三列排版',
    description: '将内容排列为三列',
    keywords: ['columns', 'fl', 'sanl', '三列', '分栏'],
    category: 'advanced',
  },
  {
    id: 'details',
    label: '折叠块',
    description: '用摘要收起长内容',
    keywords: ['details', 'toggle', 'zd', 'zdk', '折叠', '展开'],
    category: 'advanced',
  },
  {
    id: 'table',
    label: '表格',
    description: '插入三列表格，支持调整行列',
    keywords: ['table', 'bg', '表格', '行列'],
    category: 'advanced',
  },
  {
    id: 'divider',
    label: '分隔线',
    description: '分隔不同内容',
    keywords: ['divider', 'horizontal rule', 'hr', 'fgx', 'fg', '分隔线'],
    category: 'advanced',
    shortcut: '---',
  },
  {
    id: 'diagram',
    label: 'Draw.io 图表',
    description: '绘制流程图与架构图',
    keywords: ['drawio', 'diagram', 'ht', 'tb', '图表', '流程图'],
    category: 'media',
  },
  {
    id: 'html',
    label: 'HTML',
    description: '插入可交互的 HTML 内容',
    keywords: ['html', 'wy', '网页', '交互内容'],
    category: 'media',
  },
  {
    id: 'image',
    label: '图片',
    description: '上传并插入图片',
    keywords: ['image', 'picture', 'photo', 'tp', '图片', '图像', '照片'],
    category: 'media',
  },
  {
    id: 'attachment',
    label: '附件',
    description: '上传并插入文件',
    keywords: ['attachment', 'file', 'fj', '附件', '文件'],
    category: 'media',
  },
];

function normalize(value: string): string {
  return value
    .toLocaleLowerCase()
    .normalize('NFKC')
    .replace(/[\s_-]+/g, '');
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

  const matches = slashItems.filter(item => {
    const searchValues = [item.id, item.label, ...item.keywords];
    const queryWords = query
      .trim()
      .toLocaleLowerCase()
      .normalize('NFKC')
      .split(/[\s_-]+/)
      .filter(Boolean);

    if (queryWords.length > 1) {
      const searchWords = searchValues.flatMap(value =>
        value
          .toLocaleLowerCase()
          .normalize('NFKC')
          .split(/[\s_-]+/),
      );
      return queryWords.every(word => searchWords.some(candidate => candidate.startsWith(word)));
    }

    return searchValues.some(value => fuzzyIncludes(normalize(value), normalizedQuery));
  });
  const directMatch = (item: SlashItem) =>
    [item.id, item.label, ...item.keywords].some(value => normalize(value).startsWith(normalizedQuery));
  return matches.sort((a, b) => Number(directMatch(b)) - Number(directMatch(a)));
}
