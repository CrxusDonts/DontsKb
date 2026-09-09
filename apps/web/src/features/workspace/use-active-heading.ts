import { useEffect, useState, type RefObject } from 'react';

/** Observe only the current writing surface, excluding history previews and dialogs. */
export function useActiveHeading(root: RefObject<HTMLElement | null>, documentId?: string, enabled = true) {
  const [active, setActive] = useState<string>();
  useEffect(() => {
    if (!enabled) return;
    const editor = root.current?.querySelector<HTMLElement>('.editor-slot');
    if (!editor) return;
    let frame = 0;
    let headings: HTMLElement[] = [];
    let structureChanged = true;
    const update = () => {
      frame = 0;
      if (structureChanged) {
        headings = [...editor.querySelectorAll<HTMLElement>('.document-editor-content :is(h1,h2,h3,h4,h5,h6)[data-blockid]')];
        structureChanged = false;
      }
      let selected = headings[0];
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > window.innerHeight / 2) break;
        selected = heading;
      }
      setActive(selected?.dataset.blockid);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    const mutation = new MutationObserver(() => { structureChanged = true; schedule(); });
    resize?.observe(editor);
    mutation.observe(editor, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-blockid'] });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame); resize?.disconnect(); mutation.disconnect();
      window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule);
    };
  }, [root, documentId, enabled]);
  return active;
}
