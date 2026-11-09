type ImeEvent = {
  key?: string;
  keyCode?: number;
  isComposing?: boolean;
  nativeEvent?: { key?: string; isComposing?: boolean };
};

/** React synthetic events and native keyboard events share this IME guard. */
export function isImeComposing(event: ImeEvent): boolean {
  const native = event.nativeEvent ?? event;
  // Older WebKit reports 229 when compositionend precedes the final keydown.
  // The deprecation scanner has no comment exemptions; keep this legacy read here.
  return native.isComposing === true || native.key === 'Process' || (native as { keyCode?: number }).keyCode === 229;
}
