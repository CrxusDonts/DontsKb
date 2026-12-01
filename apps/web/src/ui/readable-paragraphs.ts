type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[] };

function length(node: MarkdownNode): number {
  return node.value?.length ?? node.children?.reduce((size, child) => size + length(child), 0) ?? 0;
}

const sentenceBreakLength = 120;

/** Display-only sentence breaks. Inline markup and the original copy payload remain intact. */
export function readableParagraphs({ incremental = false } = {}) {
  // A streamed sentence starts on its final line as soon as the previous group is complete.
  const minimumLength = incremental ? sentenceBreakLength : 180;
  return (tree: MarkdownNode) => {
    function visit(parent: MarkdownNode) {
      if (!parent.children) return;
      parent.children = parent.children.flatMap(node => {
        if (node.type !== 'paragraph' || length(node) <= minimumLength) {
          visit(node);
          return [node];
        }
        const paragraphs: MarkdownNode[] = [];
        let children: MarkdownNode[] = [];
        let size = 0;
        for (const child of node.children ?? []) {
          const parts =
            child.type === 'text' && child.value
              ? [...child.value.matchAll(/[\s\S]+?(?:[。！？]\s*|[.!?](?=\s*[A-Z])\s*|$)/g)].map(match => ({
                  ...child,
                  value: match[0],
                }))
              : [child];
          for (const part of parts) {
            children.push(part);
            size += length(part);
            if (size >= sentenceBreakLength && part.type === 'text' && /[。！？.!?]\s*$/.test(part.value ?? '')) {
              paragraphs.push({ type: 'paragraph', children });
              children = [];
              size = 0;
            }
          }
        }
        if (children.length) paragraphs.push({ type: 'paragraph', children });
        return paragraphs.length > 1 ? paragraphs : [node];
      });
    }
    visit(tree);
  };
}
