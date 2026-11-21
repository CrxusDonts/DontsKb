import { createContext, useCallback, useMemo, useRef, useState } from 'react';
import type { CaptureFilters, CaptureKind, CaptureView } from '../capture-api';

export type { CaptureKind, CaptureView };

export interface CaptureFilterState {
  view: CaptureView;
  kind?: CaptureKind;
  tag?: string;
  q?: string;
}

export const captureViewNames: Record<CaptureView, string> = {
  all: '全部收藏',
  pinned: '星标置顶',
  random: '随便看看',
  archived: '已归档',
  trashed: '收集回收站',
};

export const captureKindNames: Record<CaptureKind, string> = {
  note: '想法',
  link: '链接',
  quote: '摘录',
  image: '图片',
};

const VALID_VIEWS = new Set<CaptureView>(['all', 'pinned', 'random', 'archived', 'trashed']);
const VALID_KINDS = new Set<CaptureKind>(['note', 'link', 'quote', 'image']);

export function filtersFromSearch(search: Record<string, unknown>): CaptureFilterState {
  const rawView = search.view;
  const view: CaptureView =
    typeof rawView === 'string' && VALID_VIEWS.has(rawView as CaptureView) ? (rawView as CaptureView) : 'all';
  const rawKind = search.kind ?? search.type;
  const kind: CaptureKind | undefined =
    typeof rawKind === 'string' && VALID_KINDS.has(rawKind as CaptureKind) ? (rawKind as CaptureKind) : undefined;
  const tag = typeof search.tag === 'string' ? search.tag.trim() : '';
  const rawQ = search.q ?? search.query;
  const q = typeof rawQ === 'string' ? rawQ.trim() : '';
  return {
    view,
    ...(kind ? { kind } : {}),
    ...(tag.length > 0 ? { tag } : {}),
    ...(q.length > 0 ? { q } : {}),
  };
}

export function searchFromFilters(filters: CaptureFilterState): Record<string, string> {
  return {
    ...(filters.view !== 'all' ? { view: filters.view } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.tag ? { tag: filters.tag } : {}),
    ...(filters.q ? { q: filters.q } : {}),
  };
}

export function captureFiltersFromState(filters: CaptureFilterState): CaptureFilters {
  return {
    view: filters.view,
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.tag ? { tag: filters.tag } : {}),
    ...(filters.q ? { q: filters.q } : {}),
  };
}

type ChangeFilters = (filters: CaptureFilterState) => Promise<void>;

// 侧栏导航与工作台为兄弟组件，通过此控制器统一路由筛选变更。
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
