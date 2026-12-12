import type { AnimationEvent, CSSProperties } from 'react';

export interface DialogOrigin {
  anchor: 'top' | 'center';
  x: number;
  y: number;
  width: number;
  height: number;
  radius: string;
}

/** Read only at a navigation boundary. Never fly back to a stale or offscreen rectangle. */
export function measureDialogOrigin(
  source: HTMLElement | null,
  anchor: DialogOrigin['anchor'] = 'center',
): DialogOrigin | undefined {
  if (!source?.isConnected || source.checkVisibility?.({ visibilityProperty: true }) === false) return;
  const rect = source.getBoundingClientRect();
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(document.documentElement.clientWidth, rect.right);
  const bottom = Math.min(document.documentElement.clientHeight, rect.bottom);
  if (right <= left || bottom <= top) return;
  const style = getComputedStyle(source);
  return {
    anchor,
    x: (left + right - document.documentElement.clientWidth) / 2,
    y: (top + bottom - document.documentElement.clientHeight) / 2,
    width: right - left,
    height: bottom - top,
    radius: [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ].join(' '),
  };
}

export function dialogOriginStyle(origin: DialogOrigin): CSSProperties {
  // Reveal a reader from its top edge so the first frame never shows a random
  // middle paragraph. Images keep their center aligned with the thumbnail.
  const horizontal = `max(0px, 50% - ${origin.width / 2}px)`;
  const vertical = `max(0px, 50% - ${origin.height / 2}px)`;
  const top = origin.anchor === 'top';
  const offset = top ? `calc(${origin.y}px + ${vertical})` : `${origin.y}px`;
  const inset = top ? `0 ${horizontal} max(0px, 100% - ${origin.height}px)` : `${vertical} ${horizontal}`;
  return {
    '--kb-source-offset': `translate(${origin.x}px, ${offset})`,
    '--kb-source-clip': `inset(${inset} round ${origin.radius})`,
    '--kb-source-opacity': top ? 0 : 1,
  } as CSSProperties;
}

/** CSS shortens a reversed transition. Release Radix presence and focus on the same frame. */
export function matchSharedExit(event: AnimationEvent<HTMLElement>) {
  const el = event.currentTarget;
  if (event.target !== el || event.animationName !== 'kb-surface-exit' || !el.getAnimations) return;
  const animations = el.getAnimations();
  const property = el.dataset.slot === 'dialog-overlay' ? 'opacity' : 'clip-path';
  const travel = animations.find(a => a instanceof CSSTransition && a.transitionProperty === property);
  const duration = Number(travel?.effect?.getComputedTiming().duration ?? 0);
  for (const animation of animations) {
    if (
      !(animation instanceof CSSAnimation && animation.animationName === 'kb-surface-exit') &&
      !(animation instanceof CSSTransition && animation.transitionProperty === 'opacity')
    )
      continue;
    const length = Number(animation.effect?.getComputedTiming().duration);
    if (length <= duration) continue;
    if (duration === 0) animation.finish();
    else animation.playbackRate = length / duration;
  }
}
