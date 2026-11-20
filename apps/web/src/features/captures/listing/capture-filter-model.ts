import { createContext, useCallback, useMemo, useRef, useState } from 'react';
import type { CaptureFilters } from '../capture-api';

export type CaptureState = 'pending' | 'organized' | 'archived';
export type CaptureKind = 'note' | 'link' | 'quote' | 'image';
export type CaptureSource = 'web' | 'cli' | 'extension' | 'agent';
export interface CaptureFilterState {
  state: CaptureState;
  trashed: boolean;
  kind?: CaptureKind;
  source?: CaptureSource;
  tag?: string;
  query?: string;
}
export const captureStateNames = { pending: '未整理', organized: '已整理', archived: '已归档' } as const;
export const captureKindNames = { note: '想法', link: '链接', quote: '摘录', image: '图片' } as const;
export const captureSourceNames = { web: 'Web', cli: 'CLI', extension: '浏览器扩展', agent: 'Agent' } as const;
const isTrue = (value: unknown) => value === true || value === 'true';
export function filtersFromSearch(search: Record<string, unknown>): CaptureFilterState {
  const kind = search.kind ?? search.type;
  const query = search.query ?? search.q;
  const tag = typeof search.tag === 'string' ? search.tag.trim() : '';
  return {
    state:
      !isTrue(search.unorganized) &&
      (search.organizationState === 'organized' || search.organizationState === 'archived')
        ? search.organizationState
        : 'pending',
    trashed: isTrue(search.trashed),
    ...(kind === 'note' || kind === 'link' || kind === 'quote' || kind === 'image' ? { kind } : {}),
    ...(search.source === 'web' || search.source === 'cli' || search.source === 'extension' || search.source === 'agent'
      ? { source: search.source }
      : {}),
    ...(tag.length > 0 ? { tag } : {}),
    ...(typeof query === 'string' && query.length > 0 ? { query } : {}),
  };
}
export function searchFromFilters(filters: CaptureFilterState): Record<string, string> {
  return {
    ...(filters.state !== 'pending' ? { organizationState: filters.state } : {}),
    ...(filters.trashed ? { trashed: 'true' } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.tag ? { tag: filters.tag } : {}),
    ...(filters.query ? { query: filters.query } : {}),
  };
}
export function captureFiltersFromState(filters: CaptureFilterState): CaptureFilters {
  return {
    ...(filters.trashed ? { trashed: true } : { organizationState: filters.state }),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.tag ? { tag: filters.tag } : {}),
    ...(filters.query ? { query: filters.query } : {}),
  };
}
type ChangeFilters = (filters: CaptureFilterState) => Promise<void>;
// The sidebar and workbench remain siblings; all sidebar changes enter the workbench's guard.
export function useCaptureFilterController() {
  const handler = useRef<ChangeFilters | null>(null);
  const [frozen, setFrozen] = useState(false);
  const changeFilters = useCallback<ChangeFilters>(async filters => {
    await handler.current?.(filters);
  }, []);
  const register = useCallback((change: ChangeFilters) => {
    handler.current = change;
    return () => {
      if (handler.current === change) handler.current = null;
    };
  }, []);
  return useMemo(() => ({ changeFilters, register, frozen, setFrozen }), [changeFilters, register, frozen]);
}
export const CaptureFilterNavigationContext = createContext<ReturnType<typeof useCaptureFilterController> | null>(null);
