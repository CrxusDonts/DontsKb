import { common, createLowlight } from 'lowlight';
import { createElement, type ReactNode } from 'react';

const lowlight = createLowlight(common);
function renderNode(
  node: { type: string; value?: string; properties?: Record<string, unknown>; children?: unknown[] },
  key: number,
): ReactNode {
  if (node.type === 'text') return node.value;
  return createElement(
    'span',
    { key, className: Array.isArray(node.properties?.className) ? node.properties.className.join(' ') : undefined },
    node.children?.map((child, index) => renderNode(child as Parameters<typeof renderNode>[0], index)),
  );
}
export default function AgentHighlightedCode({ code, language }: { code: string; language: string | undefined }) {
  try {
    const tree = language && lowlight.registered(language) ? lowlight.highlight(language, code) : null;
    return tree ? tree.children.map((node, index) => renderNode(node, index)) : code;
  } catch {
    return code;
  }
}
