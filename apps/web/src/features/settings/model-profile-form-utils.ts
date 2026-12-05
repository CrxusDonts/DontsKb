import { isImeComposing } from '@dontskb/editor/browser/ime';
import { type KeyboardEvent, useRef } from 'react';
import type { ModelProfile } from './model-profiles-api';

export const DEFAULT_MAX_OUTPUT_TOKENS = 16384;
export const MIN_CONTEXT_WINDOW_TOKENS = 8192;
export const MAX_CONTEXT_WINDOW_TOKENS = 4000000;

export function editableOutputCap(profile: ModelProfile | null): string {
  return profile && profile.options.outputCapSource !== 'model_default' ? String(profile.options.maxOutputTokens) : '';
}

export function editableContextWindow(profile: ModelProfile | null): string {
  return profile?.options.contextWindowTokens != null ? String(profile.options.contextWindowTokens) : '';
}

export function visionPreferenceFromFlag(supportsVision: boolean | null | undefined): string {
  return supportsVision === true ? 'supported' : supportsVision === false ? 'unsupported' : 'unknown';
}

export function validateMaxOutputTokens(rawMaxTokens: string): string | null {
  const trimmed = rawMaxTokens.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 2147483647) {
    return '最大输出 token 需为正整数。';
  }
  return null;
}

export function validateContextWindow(rawContextWindow: string, rawMaxTokens: string): string | null {
  const trimmed = rawContextWindow.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < MIN_CONTEXT_WINDOW_TOKENS || parsed > MAX_CONTEXT_WINDOW_TOKENS) {
    return `上下文窗口需为 ${MIN_CONTEXT_WINDOW_TOKENS} 到 ${MAX_CONTEXT_WINDOW_TOKENS} 之间的整数。`;
  }
  const effectiveMaxOutput = rawMaxTokens.trim() === '' ? DEFAULT_MAX_OUTPUT_TOKENS : Number(rawMaxTokens.trim());
  if (Number.isFinite(effectiveMaxOutput) && parsed <= effectiveMaxOutput) {
    return `上下文窗口必须大于最大输出 token（当前 ${effectiveMaxOutput}）。`;
  }
  return null;
}

/** Guards Radix Select triggers and popups against Enter/Escape during IME composition. */
export function useSelectImeGuard() {
  const composing = useRef(false);
  const onCompositionStart = () => {
    composing.current = true;
  };
  const onCompositionEnd = () => {
    composing.current = false;
  };
  const onKeyDownCapture = (event: KeyboardEvent) => {
    if ((composing.current || isImeComposing(event)) && ['Enter', 'Escape'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const onEscapeKeyDown = (event: globalThis.KeyboardEvent) => {
    if (composing.current || isImeComposing(event)) event.preventDefault();
  };
  return {
    triggerProps: { onCompositionStart, onCompositionEnd, onKeyDownCapture },
    contentProps: { onCompositionStart, onCompositionEnd, onKeyDownCapture, onEscapeKeyDown },
  };
}
