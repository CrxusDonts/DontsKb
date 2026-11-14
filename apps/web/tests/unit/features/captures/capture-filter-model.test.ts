import { describe, expect, it } from 'vitest';
import { filtersFromSearch, searchFromFilters } from '../../../../src/features/captures/listing/capture-filter-model';

describe('capture filter URL contract', () => {
  it('round trips canonical filters without emitting default values', () => {
    expect(searchFromFilters({ state: 'pending', trashed: false })).toEqual({});
    const filters = {
      state: 'organized' as const,
      trashed: true,
      kind: 'quote' as const,
      source: 'agent' as const,
      query: '设计',
    };
    expect(searchFromFilters(filters)).toEqual({
      organizationState: 'organized',
      trashed: 'true',
      kind: 'quote',
      source: 'agent',
      query: '设计',
    });
    expect(filtersFromSearch(searchFromFilters(filters))).toEqual(filters);
  });
  it('accepts old aliases and prioritizes unorganized over contradictory state', () => {
    expect(
      filtersFromSearch({ q: '旧搜索', type: 'link', unorganized: 'true', organizationState: 'archived' }),
    ).toEqual({ state: 'pending', trashed: false, query: '旧搜索', kind: 'link' });
    expect(
      filtersFromSearch({ q: 'old', query: 'new', type: 'link', kind: 'image', source: 'agent', trashed: true }),
    ).toEqual({ state: 'pending', trashed: true, query: 'new', kind: 'image', source: 'agent' });
  });
  it('drops invalid values and uses pending as the default', () => {
    expect(
      filtersFromSearch({ organizationState: 'no', kind: 'file', source: 'mobile', query: 1, trashed: 'false' }),
    ).toEqual({ state: 'pending', trashed: false });
  });
});
