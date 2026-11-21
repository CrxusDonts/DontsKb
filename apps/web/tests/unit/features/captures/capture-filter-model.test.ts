import { expect, it } from 'vitest';
import {
  captureFiltersFromState,
  filtersFromSearch,
  searchFromFilters,
} from '../../../../src/features/captures/listing/capture-filter-model';

it('parses v2 views, kind, tag and search query cleanly and omits defaults from URL search', () => {
  expect(filtersFromSearch({})).toEqual({ view: 'all' });
  expect(searchFromFilters({ view: 'all' })).toEqual({});

  const parsed = filtersFromSearch({ view: 'random', type: 'quote', tag: ' 设计系统 ', q: '  瀑布流  ' });
  expect(parsed).toEqual({ view: 'random', kind: 'quote', tag: '设计系统', q: '瀑布流' });
  expect(searchFromFilters(parsed)).toEqual({ view: 'random', kind: 'quote', tag: '设计系统', q: '瀑布流' });
  expect(captureFiltersFromState(parsed)).toEqual({
    view: 'random',
    kind: 'quote',
    tag: '设计系统',
    q: '瀑布流',
  });
});

it('falls back invalid view or kind values safely', () => {
  expect(filtersFromSearch({ view: 'pending', kind: 'unknown', tag: '   ', q: '' })).toEqual({ view: 'all' });
  expect(filtersFromSearch({ view: 'trashed', query: '旧关键词参数' })).toEqual({
    view: 'trashed',
    q: '旧关键词参数',
  });
});
