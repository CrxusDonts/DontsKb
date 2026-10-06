const disclosures = new WeakSet<HTMLDetailsElement>();
const animations = new Set<Animation>();

function enhanceDisclosure(details: HTMLDetailsElement) {
  if (disclosures.has(details)) return;
  const summary = details.querySelector('summary');
  if (!summary) return;
  disclosures.add(details);
  const content = document.createElement('div');
  content.className = 'disclosure-content';
  for (const child of [...details.childNodes]) if (child !== summary) content.append(child);
  details.append(content);
  let animation: Animation | undefined;
  let expanded = details.open;
  content.inert = !expanded;
  details.dataset.expanded = String(expanded);
  const settle = () => {
    animation?.cancel();
    if (animation) animations.delete(animation);
    animation = undefined;
    details.open = expanded;
    content.inert = !expanded;
    details.style.removeProperty('overflow');
  };
  reveal.set(details, () => {
    expanded = true;
    details.dataset.expanded = 'true';
    settle();
  });
  summary.addEventListener('click', event => {
    event.preventDefault();
    const start = details.getBoundingClientRect().height;
    expanded = !expanded;
    animation?.cancel();
    if (animation) animations.delete(animation);
    animation = undefined;
    details.open = true;
    content.inert = !expanded;
    details.dataset.expanded = String(expanded);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      settle();
      return;
    }
    if (!expanded) details.open = false;
    const end = details.getBoundingClientRect().height;
    details.open = true;
    details.style.overflow = 'hidden';
    animation = details.animate([{ height: `${start}px` }, { height: `${end}px` }], {
      duration: 300,
      easing: 'cubic-bezier(.2, 0, .2, 1)',
    });
    animations.add(animation);
    animation.onfinish = settle;
  });
  // Rendering failures can open the Mermaid source without a click.
  details.addEventListener('toggle', () => {
    if (animation) return;
    expanded = details.open;
    content.inert = !expanded;
    details.dataset.expanded = String(expanded);
  });
}

const reveal = new WeakMap<HTMLDetailsElement, () => void>();

export function enhanceDisclosures(root: ParentNode) {
  for (const details of root.querySelectorAll<HTMLDetailsElement>('.toc details, .prose details'))
    enhanceDisclosure(details);
}

export function finishDisclosures() {
  for (const animation of animations) animation.finish();
}

export function revealHeading(heading: HTMLElement) {
  let ancestor = heading.parentElement;
  while (ancestor) {
    if (ancestor instanceof HTMLDetailsElement) {
      const expand = reveal.get(ancestor);
      if (expand) expand();
      else ancestor.open = true;
    }
    ancestor = ancestor.parentElement;
  }
}
