import { type MindMapBlockData, type MindMapNode, mindMapBranchSide } from '../rich-blocks';

export interface MindMapThemeTokens {
  bg: string;
  surface: string;
  rootBg: string;
  rootBorder: string;
  border: string;
  line: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentSoft: string;
  fontFamily: string;
}

interface MeasuredNode {
  node: MindMapNode;
  depth: number;
  side: 'left' | 'right';
  width: number;
  height: number;
  lines: string[];
  subtreeHeight: number;
  x: number;
  y: number;
  children: MeasuredNode[];
}

const NODE_PAD_X = 14;
const NODE_PAD_Y = 9;
const ROOT_PAD_X = 18;
const ROOT_PAD_Y = 12;
const LINE_HEIGHT = 20;
const MAX_NODE_WIDTH = 220;
const MIN_NODE_WIDTH = 72;
const H_GAP = 42;
const V_GAP = 14;
const CANVAS_PAD = 36;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function charVisualWidth(ch: string, fontSize: number): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code >= 0x2e80 && code <= 0x9fff) return fontSize;
  if (code >= 0xac00 && code <= 0xd7af) return fontSize;
  if (code >= 0xff00 && code <= 0xffef) return fontSize;
  return fontSize * 0.56;
}

function wrapText(text: string, fontSize: number, maxTextWidth: number): { lines: string[]; maxWidth: number } {
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;
  let maxWidth = 0;

  for (const ch of Array.from(text)) {
    const w = charVisualWidth(ch, fontSize);
    if (current && currentWidth + w > maxTextWidth) {
      lines.push(current);
      maxWidth = Math.max(maxWidth, currentWidth);
      current = ch;
      currentWidth = w;
    } else {
      current += ch;
      currentWidth += w;
    }
  }
  if (current) {
    lines.push(current);
    maxWidth = Math.max(maxWidth, currentWidth);
  }
  if (lines.length === 0) {
    return { lines: [''], maxWidth: 0 };
  }
  return { lines, maxWidth };
}

function measureBranch(node: MindMapNode, depth: number, side: 'left' | 'right'): MeasuredNode {
  const fontSize = depth === 0 ? 15 : depth === 1 ? 14 : 13;
  const padX = depth === 0 ? ROOT_PAD_X : NODE_PAD_X;
  const padY = depth === 0 ? ROOT_PAD_Y : NODE_PAD_Y;
  const noteExtra = node.note ? 14 : 0;
  const { lines, maxWidth } = wrapText(node.text, fontSize, MAX_NODE_WIDTH - padX * 2 - noteExtra);
  const width = Math.max(MIN_NODE_WIDTH, Math.ceil(maxWidth + padX * 2 + noteExtra));
  const height = Math.max(34, lines.length * LINE_HEIGHT + padY * 2);
  const children = node.children.map(child => measureBranch(child, depth + 1, side));
  const childrenHeight =
    children.length === 0
      ? 0
      : children.reduce((acc, item) => acc + item.subtreeHeight, 0) + V_GAP * (children.length - 1);
  const subtreeHeight = Math.max(height, childrenHeight);
  return { node, depth, side, width, height, lines, subtreeHeight, x: 0, y: 0, children };
}

function layoutSide(items: MeasuredNode[], anchorX: number, centerY: number, side: 'left' | 'right'): void {
  if (items.length === 0) return;
  const totalHeight = items.reduce((acc, item) => acc + item.subtreeHeight, 0) + V_GAP * (items.length - 1);
  let cursorY = centerY - totalHeight / 2;

  for (const item of items) {
    const itemCenterY = cursorY + item.subtreeHeight / 2;
    item.y = itemCenterY - item.height / 2;
    item.x = side === 'right' ? anchorX + H_GAP : anchorX - H_GAP - item.width;
    const childAnchorX = side === 'right' ? item.x + item.width : item.x;
    layoutSide(item.children, childAnchorX, itemCenterY, side);
    cursorY += item.subtreeHeight + V_GAP;
  }
}

function collectNodes(root: MeasuredNode, list: MeasuredNode[]): void {
  list.push(root);
  for (const child of root.children) collectNodes(child, list);
}

function renderEdge(parent: MeasuredNode, child: MeasuredNode, lineColor: string): string {
  const startX = child.side === 'right' ? parent.x + parent.width : parent.x;
  const startY = parent.y + parent.height / 2;
  const endX = child.side === 'right' ? child.x : child.x + child.width;
  const endY = child.y + child.height / 2;
  const midX = (startX + endX) / 2;
  return `<path d="M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${midX.toFixed(1)} ${startY.toFixed(1)}, ${midX.toFixed(1)} ${endY.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}" fill="none" stroke="${escapeXml(lineColor)}" stroke-width="1.5" stroke-linecap="round" />`;
}

export function renderMindMapToSvg(data: MindMapBlockData, theme: MindMapThemeTokens): string {
  const fontSizeRoot = 15;
  const { lines: rootLines, maxWidth: rootTextW } = wrapText(
    data.root.text,
    fontSizeRoot,
    MAX_NODE_WIDTH - ROOT_PAD_X * 2 - (data.root.note ? 14 : 0),
  );
  const rootWidth = Math.max(96, Math.ceil(rootTextW + ROOT_PAD_X * 2 + (data.root.note ? 14 : 0)));
  const rootHeight = Math.max(40, rootLines.length * LINE_HEIGHT + ROOT_PAD_Y * 2);

  const rightBranches: MeasuredNode[] = [];
  const leftBranches: MeasuredNode[] = [];
  const total = data.root.children.length;
  data.root.children.forEach((child, index) => {
    const side = mindMapBranchSide(data.layout, index, total);
    const measured = measureBranch(child, 1, side);
    if (side === 'right') rightBranches.push(measured);
    else leftBranches.push(measured);
  });

  const rootMeasured: MeasuredNode = {
    node: data.root,
    depth: 0,
    side: 'right',
    width: rootWidth,
    height: rootHeight,
    lines: rootLines,
    subtreeHeight: rootHeight,
    x: 0,
    y: -rootHeight / 2,
    children: [...rightBranches, ...leftBranches],
  };

  layoutSide(rightBranches, rootWidth, 0, 'right');
  layoutSide(leftBranches, 0, 0, 'left');

  const all: MeasuredNode[] = [];
  collectNodes(rootMeasured, all);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of all) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.width);
    maxY = Math.max(maxY, item.y + item.height);
  }

  const offsetX = CANVAS_PAD - minX;
  const offsetY = CANVAS_PAD - minY;
  const svgWidth = Math.ceil(maxX - minX + CANVAS_PAD * 2);
  const svgHeight = Math.ceil(maxY - minY + CANVAS_PAD * 2);

  for (const item of all) {
    item.x += offsetX;
    item.y += offsetY;
  }

  const edges: string[] = [];
  const walkEdges = (node: MeasuredNode) => {
    for (const child of node.children) {
      edges.push(renderEdge(node, child, theme.line));
      walkEdges(child);
    }
  };
  walkEdges(rootMeasured);

  const nodesSvg = all.map(item => {
    const isRoot = item.depth === 0;
    const isLevel1 = item.depth === 1;
    const fill = isRoot ? theme.rootBg : theme.surface;
    const stroke = isRoot ? theme.rootBorder : theme.border;
    const strokeWidth = isRoot ? 1.2 : 0.8;
    const fontSize = isRoot ? 15 : isLevel1 ? 14 : 13;
    const fontWeight = isRoot ? 600 : isLevel1 ? 500 : 400;
    const padX = isRoot ? ROOT_PAD_X : NODE_PAD_X;
    const textStartY = item.y + (item.height - item.lines.length * LINE_HEIGHT) / 2 + fontSize;
    const tspans = item.lines
      .map(
        (line, idx) =>
          `<tspan x="${(item.x + padX).toFixed(1)}" y="${(textStartY + idx * LINE_HEIGHT).toFixed(1)}">${escapeXml(line)}</tspan>`,
      )
      .join('');
    const noteDot = item.node.note
      ? `<circle cx="${(item.x + item.width - 10).toFixed(1)}" cy="${(item.y + item.height / 2).toFixed(1)}" r="3" fill="${escapeXml(theme.accent)}" />`
      : '';
    return `<g><rect x="${item.x.toFixed(1)}" y="${item.y.toFixed(1)}" width="${item.width.toFixed(1)}" height="${item.height.toFixed(1)}" rx="8" ry="8" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" /><text font-family="${escapeXml(theme.fontFamily)}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${escapeXml(theme.ink)}">${tspans}</text>${noteDot}</g>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" role="img" aria-label="${escapeXml(data.root.text)}"><rect x="0" y="0" width="${svgWidth}" height="${svgHeight}" fill="${escapeXml(theme.bg)}" /><g>${edges.join('')}</g><g>${nodesSvg.join('')}</g></svg>`;
}
