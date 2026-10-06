/** Preserve identity while making same-name choices distinguishable and searchable. */
export function pagePaths<T extends { id: string; title: string; displayTitle?: string; parentId: string | null }>(
  pages: readonly T[],
): (T & { title: string })[] {
  const byId = new Map(pages.map(page => [page.id, page]));
  return pages.map(page => {
    const parts = [page.displayTitle ?? page.title];
    const seen = new Set([page.id]);
    let parent = page.parentId;
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      const ancestor = byId.get(parent);
      if (!ancestor) break;
      parts.unshift(ancestor.displayTitle ?? ancestor.title);
      parent = ancestor.parentId;
    }
    return { ...page, title: parts.join(' / ') };
  });
}
