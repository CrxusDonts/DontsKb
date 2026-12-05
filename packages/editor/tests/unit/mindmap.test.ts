import {
  isDontskbRichBlockLanguage,
  type MindMapBlockData,
  mindMapBranchSide,
  mindMapToOutlineBlocks,
  parseMindMapMarkdown,
  parseRichBlock,
  richBlockKindLabel,
  serializeMindMapMarkdown,
} from '@dontskb/editor/rich-blocks';
import { renderMindMapToSvg } from '@dontskb/editor/browser/mindmap-svg-export';
import { describe, expect, it } from 'vitest';

const SAMPLE_THEME = {
  bg: '#fbfbfa',
  surface: '#fbfbfa',
  rootBg: '#fbfbfa',
  rootBorder: '#c8c8c3',
  border: '#dcdcd8',
  line: '#b4b4b9',
  ink: '#111113',
  inkMuted: '#6e6e73',
  accent: '#b4791f',
  accentSoft: '#f6ebd4',
  fontFamily: 'system-ui, sans-serif',
} as const;

describe('dontskb-mindmap schema & parser', () => {
  it('registers dontskb-mindmap as a controlled rich block language', () => {
    expect(isDontskbRichBlockLanguage('dontskb-mindmap')).toBe(true);
    expect(isDontskbRichBlockLanguage(' DONTSKB-MINDMAP ')).toBe(true);
    expect(richBlockKindLabel('dontskb-mindmap')).toBe('思维导图');
  });

  it('parses headings, nested lists, notes, and round-trips via serializeMindMapMarkdown', () => {
    const source = [
      '# 从零写好一篇技术复盘',
      '> 全文控制在 2500 字以内',
      '> 面向一线研发读者',
      '## 1. 背景与现场',
      '- 线上现象与影响面',
      '  > 放监控截图与受影响接口列表',
      '- 为什么当时没第一时间发现',
      '  - 告警阈值偏宽',
      '## 2. 根因拆解',
      '- 直接诱因',
    ].join('\n');

    const parsed = parseRichBlock('dontskb-mindmap', source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.language !== 'dontskb-mindmap') throw new Error('expected mindmap');

    expect(parsed.data.layout).toBe('right');
    expect(parsed.data.nodeCount).toBe(7);
    expect(parsed.data.root.text).toBe('从零写好一篇技术复盘');
    expect(parsed.data.root.note).toBe('全文控制在 2500 字以内\n面向一线研发读者');
    expect(parsed.data.root.children).toHaveLength(2);
    expect(parsed.data.root.children[0]?.children[0]?.note).toBe('放监控截图与受影响接口列表');
    expect(parsed.data.root.children[0]?.children[1]?.children[0]?.text).toBe('告警阈值偏宽');

    const serialized = serializeMindMapMarkdown(parsed.data);
    expect(serialized).not.toContain('---');
    const reparsed = parseMindMapMarkdown(serialized);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) throw new Error('expected reparsed ok');
    expect(reparsed.data).toEqual(parsed.data);
  });

  it('parses optional layout frontmatter and preserves non-default layout on serialization', () => {
    const source = ['---', 'layout: both', 'ignored: value', '---', '# 主题', '## 分支 A', '## 分支 B'].join('\n');
    const parsed = parseMindMapMarkdown(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('expected ok');
    expect(parsed.data.layout).toBe('both');

    const serialized = serializeMindMapMarkdown(parsed.data);
    expect(serialized.startsWith('---\nlayout: both\n---\n')).toBe(true);
    const reparsed = parseMindMapMarkdown(serialized);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) throw new Error('expected ok');
    expect(reparsed.data.layout).toBe('both');
  });

  it('normalizes multiple H1 headings and pure lists into a single-root tree', () => {
    const multiH1 = parseMindMapMarkdown('# 主干\n# 补充一\n# 补充二');
    expect(multiH1.ok).toBe(true);
    if (!multiH1.ok) throw new Error('expected ok');
    expect(multiH1.data.root.text).toBe('主干');
    expect(multiH1.data.root.children.map(c => c.text)).toEqual(['补充一', '补充二']);

    const pureSingleList = parseMindMapMarkdown('- 唯一根\n  - 子项 A\n  - 子项 B');
    expect(pureSingleList.ok).toBe(true);
    if (!pureSingleList.ok) throw new Error('expected ok');
    expect(pureSingleList.data.root.text).toBe('唯一根');
    expect(pureSingleList.data.root.children.map(c => c.text)).toEqual(['子项 A', '子项 B']);

    const pureMultiList = parseMindMapMarkdown('- 分支一\n- 分支二');
    expect(pureMultiList.ok).toBe(true);
    if (!pureMultiList.ok) throw new Error('expected ok');
    expect(pureMultiList.data.root.text).toBe('思维导图');
    expect(pureMultiList.data.root.children.map(c => c.text)).toEqual(['分支一', '分支二']);
  });

  it('rejects unrecognized plain text lines with 1-based line number in non-streaming mode', () => {
    const source = ['# 主题', '## 第一节', '- 要点一', '这里漏掉了列表符号'].join('\n');
    const parsed = parseMindMapMarkdown(source);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('expected failure');
    expect(parsed.error).toContain('第 4 行');
  });

  it('ignores blank lines and standalone HTML comments', () => {
    const source = ['<!-- outline draft -->', '# 主题', '', '## 第一节', '<!-- comment -->', '- 要点一'].join('\n');
    const parsed = parseMindMapMarkdown(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('expected ok');
    expect(parsed.data.nodeCount).toBe(3);
  });

  it('assigns deterministic branch sides in both, right, and left layouts', () => {
    expect(mindMapBranchSide('right', 0, 4)).toBe('right');
    expect(mindMapBranchSide('left', 0, 4)).toBe('left');
    expect(mindMapBranchSide('both', 0, 1)).toBe('right');
    expect([0, 1, 2].map(i => mindMapBranchSide('both', i, 3))).toEqual(['right', 'right', 'left']);
    expect([0, 1, 2, 3].map(i => mindMapBranchSide('both', i, 4))).toEqual(['right', 'right', 'left', 'left']);
    expect([0, 1, 2, 3, 4].map(i => mindMapBranchSide('both', i, 5))).toEqual([
      'right',
      'right',
      'right',
      'left',
      'left',
    ]);
  });

  it('tolerates incomplete trailing lines and unclosed frontmatter while streaming', () => {
    const unclosedFm = parseMindMapMarkdown('---\nlayout: bo', { streaming: true });
    expect(unclosedFm.ok).toBe(false);
    if (unclosedFm.ok) throw new Error('expected pending');
    expect(unclosedFm.pending).toBe(true);

    const partial = parseMindMapMarkdown('# 主题\n## 背景\n- ', { streaming: true });
    expect(partial.ok).toBe(true);
    if (!partial.ok) throw new Error('expected ok');
    expect(partial.data.nodeCount).toBe(2);

    const partialPlainTail = parseMindMapMarkdown('# 主题\n## 背景\n正在输入半截', { streaming: true });
    expect(partialPlainTail.ok).toBe(true);
    if (!partialPlainTail.ok) throw new Error('expected ok');
    expect(partialPlainTail.data.nodeCount).toBe(2);
  });

  it('enforces node count (250), depth (10), source size (64 KiB), and text/note truncation', () => {
    const longText = '字'.repeat(240);
    const longNote = '注'.repeat(1200);
    const truncated = parseMindMapMarkdown(`# ${longText}\n> ${longNote}`);
    expect(truncated.ok).toBe(true);
    if (!truncated.ok) throw new Error('expected ok');
    expect(truncated.data.root.text.length).toBe(200);
    expect(truncated.data.root.note?.length).toBe(1000);

    const tooManyNodes = ['# 根', ...Array.from({ length: 250 }, (_, i) => `- 节点 ${i + 1}`)].join('\n');
    expect(parseMindMapMarkdown(tooManyNodes).ok).toBe(false);

    const tooDeep = ['# 根', ...Array.from({ length: 10 }, (_, i) => `${'  '.repeat(i)}- 层 ${i + 1}`)].join('\n');
    expect(parseMindMapMarkdown(tooDeep).ok).toBe(false);

    const hugeSource = `# 根\n${'- a\n'.repeat(20000)}`;
    expect(parseMindMapMarkdown(hugeSource).ok).toBe(false);
  });
});

describe('mindMapToOutlineBlocks', () => {
  it('maps root note, H2, H3, and nested bullet lists without inserting H1', () => {
    const parsed = parseMindMapMarkdown(
      [
        '# 文章标题',
        '> 导语备注',
        '## 第一章',
        '> 第一章引子',
        '- 小节一',
        '  > 小节备注',
        '  - 要点 A',
        '    > 要点 A 说明',
        '    - 细节 A1',
        '  - 要点 B',
        '## 第二章',
      ].join('\n'),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('expected ok');

    const blocks = mindMapToOutlineBlocks(parsed.data);
    expect(blocks.some(b => b.type === 'heading' && b.attrs?.level === 1)).toBe(false);
    expect(blocks[0]?.type).toBe('paragraph');
    expect(blocks[0]?.content?.[0]?.text).toBe('导语备注');
    expect(blocks[1]?.type).toBe('heading');
    expect(blocks[1]?.attrs?.level).toBe(2);
    expect(blocks[2]?.type).toBe('paragraph');
    expect(blocks[3]?.type).toBe('heading');
    expect(blocks[3]?.attrs?.level).toBe(3);
    expect(blocks[4]?.type).toBe('paragraph');
    expect(blocks[5]?.type).toBe('bulletList');
    const firstItem = blocks[5]?.content?.[0];
    expect(firstItem?.type).toBe('listItem');
    expect(firstItem?.content?.[0]?.content?.[0]?.text).toBe('要点 A');
    expect(firstItem?.content?.[1]?.content?.[0]?.text).toBe('要点 A 说明');
    expect(firstItem?.content?.[2]?.type).toBe('bulletList');
    expect(blocks[6]?.type).toBe('heading');
    expect(blocks[6]?.attrs?.level).toBe(2);
  });

  it('returns empty array when only a bare root node exists', () => {
    const data: MindMapBlockData = {
      layout: 'right',
      nodeCount: 1,
      root: { id: 'root', text: '孤立主题', children: [] },
    };
    expect(mindMapToOutlineBlocks(data)).toEqual([]);
  });
});

describe('renderMindMapToSvg', () => {
  it('renders pure vector SVG without foreignObject or unresolved CSS vars and escapes XML entities', () => {
    const parsed = parseMindMapMarkdown(
      ['---', 'layout: both', '---', '# <script>alert(1)</script> & 主题', '## 分支 A', '- 子项 "1"', '## 分支 B'].join(
        '\n',
      ),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('expected ok');

    const svg = renderMindMapToSvg(parsed.data, SAMPLE_THEME);
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('foreignObject');
    expect(svg).not.toContain('var(--');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; 主题');
    expect(svg).toContain('<path ');
    expect(svg).toContain('<text ');
  });
});
