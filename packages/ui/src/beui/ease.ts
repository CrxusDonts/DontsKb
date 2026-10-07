export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const SPRING_LAYOUT = { type: 'tween', duration: 0.18, ease: EASE_OUT } as const;
export const SPRING_SWAP = SPRING_LAYOUT;
export const SPRING_PRESS = { type: 'tween', duration: 0.14, ease: EASE_OUT } as const;
export const SPRING_PANEL = SPRING_LAYOUT;
