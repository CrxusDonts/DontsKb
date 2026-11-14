/** 扣除 Android 已缩小视口部分后，键盘额外遮住的高度。 */
export function mobileKeyboardOverlap(imeHeight: number, windowHeight: number, viewportHeight: number): number {
  if (
    ![imeHeight, windowHeight, viewportHeight].every(Number.isFinite) ||
    imeHeight <= 0 ||
    windowHeight <= 0 ||
    viewportHeight <= 0
  )
    return 0;
  return Math.max(0, Math.min(imeHeight, windowHeight) - Math.max(0, windowHeight - viewportHeight));
}
