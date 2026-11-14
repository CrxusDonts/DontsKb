type ImeEvent = {
  key?: string;
  keyCode?: number;
  isComposing?: boolean;
  nativeEvent?: { key?: string; isComposing?: boolean };
};

/** React 合成事件和原生键盘事件共用这项输入法检查。 */
export function isImeComposing(event: ImeEvent): boolean {
  const native = event.nativeEvent ?? event;
  // 旧版 WebKit 会在 compositionend 先于最后一次 keydown 时报告 229。
  // 弃用扫描器不支持注释豁免，因此保留这处旧属性读取。
  return native.isComposing === true || native.key === 'Process' || (native as { keyCode?: number }).keyCode === 229;
}
