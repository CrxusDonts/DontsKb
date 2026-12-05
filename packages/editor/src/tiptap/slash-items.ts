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
  | 'rich-chart'
  | 'rich-metrics'
  | 'rich-timeline'
  | 'rich-tabs'
  | 'rich-mindmap'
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

export type SlashItemCategory = 'basic' | 'structure' | 'media';

export const slashItemCategoryLabels: Record<SlashItemCategory, string> = {
  basic: '基础排版',
  structure: '结构区块',
  media: '媒体与图表',
};

export const slashItems: readonly SlashItem[] = [
  {
    id: 'paragraph',
    label: '正文',
    description: '普通段落',
    keywords: ['paragraph', 'text', 'p', 'zw', '正文', '文本'],
    category: 'basic',
  },
  {
    id: 'heading-1',
    label: '一级标题',
    description: '用于主要章节',
    keywords: ['heading 1', 'h1', 'title', 'bt', 'bt1', 'yjbt', '标题1', '一级标题'],
    category: 'basic',
    shortcut: '#',
  },
  {
    id: 'heading-2',
    label: '二级标题',
    description: '用于章节内的小节',
    keywords: ['heading 2', 'h2', 'subtitle', 'bt', 'bt2', 'ejbt', '标题2', '二级标题'],
    category: 'basic',
    shortcut: '##',
  },
  {
    id: 'heading-3',
    label: '三级标题',
    description: '用于更细的段落层级',
    keywords: ['heading 3', 'h3', 'bt', 'bt3', 'sjbt', '标题3', '三级标题'],
    category: 'basic',
    shortcut: '###',
  },
  {
    id: 'bullet-list',
    label: '无序列表',
    description: '使用项目符号排列内容',
    keywords: ['bullet list', 'bulleted list', 'unordered list', 'ul', 'lb', 'wxlb', '项目符号', '无序列表'],
    category: 'basic',
    shortcut: '-',
  },
  {
    id: 'ordered-list',
    label: '有序列表',
    description: '按顺序排列内容',
    keywords: ['ordered list', 'numbered list', 'ol', 'lb', 'yxlb', '编号列表', '有序列表'],
    category: 'basic',
    shortcut: '1.',
  },
  {
    id: 'task-list',
    label: '待办列表',
    description: '用复选框记录待办事项',
    keywords: ['task list', 'todo', 'checklist', 'db', 'dblb', 'lb', 'rw', '代办', '待办', '任务'],
    category: 'basic',
    shortcut: '[]',
  },
  {
    id: 'ask-ai',
    label: '问 AI 写作',
    description: '调用 Agent 起草、续写或改写内容',
    keywords: ['ai', 'agent', 'ask', 'write', 'xz', 'wai', '问ai', 'AI写作', '写作', '续写', '助手'],
    category: 'structure',
    shortcut: 'AI',
  },
  {
    id: 'quote',
    label: '引用',
    description: '引用一段文字',
    keywords: ['quote', 'blockquote', 'yy', '引用', '引语'],
    category: 'structure',
    shortcut: '>',
  },
  {
    id: 'callout',
    label: '提示块',
    description: '突出提示或注意事项',
    keywords: ['callout', 'note', 'tip', 'warning', 'ts', 'tsk', '提示', '提示块', '备注', '警告'],
    category: 'structure',
    shortcut: ':::',
  },
  {
    id: 'columns-2',
    label: '双列排版',
    description: '将内容排列为两列',
    keywords: ['columns', 'fl', 'sl', '双列', '分栏'],
    category: 'structure',
  },
  {
    id: 'columns-3',
    label: '三列排版',
    description: '将内容排列为三列',
    keywords: ['columns', 'fl', 'sanl', '三列', '分栏'],
    category: 'structure',
  },
  {
    id: 'details',
    label: '折叠块',
    description: '用摘要收起长内容',
    keywords: ['details', 'toggle', 'zd', 'zdk', '折叠', '展开'],
    category: 'structure',
  },
  {
    id: 'table',
    label: '表格',
    description: '插入三列表格，支持调整行列',
    keywords: ['table', 'bg', '表格', '行列'],
    category: 'structure',
  },
  {
    id: 'divider',
    label: '分隔线',
    description: '分隔不同内容',
    keywords: ['divider', 'horizontal rule', 'hr', 'fgx', 'fg', '分隔线'],
    category: 'structure',
    shortcut: '---',
  },
  {
    id: 'code-block',
    label: '代码块',
    description: '使用等宽字体编写代码',
    keywords: ['code', 'code block', 'pre', 'dm', 'dmk', '代码', '代码块'],
    category: 'media',
    shortcut: '```',
  },
  {
    id: 'mermaid',
    label: 'Mermaid 图表',
    description: '用代码绘制流程图与架构图',
    keywords: ['mermaid', 'lct', 'tb', '图表', '流程图'],
    category: 'media',
  },
  {
    id: 'rich-chart',
    label: '数据图表',
    description: '插入柱状图、折线图或饼图模板',
    keywords: [
      'chart',
      'bar',
      'line',
      'pie',
      'dontskb-chart',
      'sjtb',
      'tb',
      '图表',
      '数据图表',
      '柱状图',
      '折线图',
      '饼图',
    ],
    category: 'media',
  },
  {
    id: 'rich-metrics',
    label: '指标卡',
    description: '插入关键指标与趋势对比卡模板',
    keywords: ['metrics', 'kpi', 'dontskb-metrics', 'zbk', 'zb', '指标', '指标卡'],
    category: 'media',
  },
  {
    id: 'rich-timeline',
    label: '时间线',
    description: '插入阶段进度与里程碑模板',
    keywords: ['timeline', 'milestone', 'dontskb-timeline', 'sjx', 'lcb', '时间线', '里程碑'],
    category: 'media',
  },
  {
    id: 'rich-tabs',
    label: '分栏视图',
    description: '插入多标签分栏切换视图模板',
    keywords: ['tabs', 'panel', 'dontskb-tabs', 'flst', 'bq', '分栏视图', '选项卡'],
    category: 'media',
  },
  {
    id: 'rich-mindmap',
    label: '思维导图',
    description: '绘制文章大纲与行文思路，支持直接编辑与展开为正文骨架',
    keywords: [
      'mindmap',
      'mind-map',
      'mind',
      'outline',
      'dontskb-mindmap',
      'swdt',
      'nt',
      'dg',
      '思维导图',
      '脑图',
      '大纲',
      '行文思路',
    ],
    category: 'media',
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

export function filterSlashItems(query: string, agentEnabled = true): SlashItem[] {
  const available = agentEnabled ? slashItems : slashItems.filter(item => item.id !== 'ask-ai');
  const normalizedQuery = normalize(query.trim());
  if (normalizedQuery.length === 0) {
    return [...available];
  }

  const matches = available.filter(item => {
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
