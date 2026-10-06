import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { type CapturePage, captureKeys } from '../../../../src/features/captures/capture-api';
import {
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from '../../../../src/features/captures/capture-cache';
import { captureFixture } from './capture-fixture';

it('rolls back only the removed card and preserves concurrent new arrivals and neighboring order', () => {
  const client = new QueryClient();
  const key = captureKeys.list({});
  const first = captureFixture({ id: 'first' }),
    target = captureFixture(),
    last = captureFixture({ id: 'last' }),
    arrival = captureFixture({ id: 'new' });
  client.setQueryData(key, { pages: [{ items: [first, target, last], nextCursor: null }], pageParams: [undefined] });
  const positions = removeCaptureFromLists(client, target.id);
  client.setQueryData(key, { pages: [{ items: [arrival, first, last], nextCursor: null }], pageParams: [undefined] });
  restoreCapturePositions(client, positions);
  expect(client.getQueryData<{ pages: CapturePage[] }>(key)?.pages[0]?.items.map(item => item.id)).toEqual([
    'new',
    'first',
    target.id,
    'last',
  ]);
});

it('removes explicitly organized cards from the unorganized cache while preserving other list order', () => {
  const client = new QueryClient();
  const first = captureFixture({ id: 'first' });
  const target = captureFixture();
  const last = captureFixture({ id: 'last' });
  for (const filters of [{}, { unorganized: true }])
    client.setQueryData(captureKeys.list(filters), {
      pages: [{ items: [first, target, last], nextCursor: 'next' }],
      pageParams: [undefined],
    });
  updateCaptureCaches(client, {
    ...target,
    documentLinks: [{ documentId: 'page', title: 'Linked', status: 'active' }],
  });
  expect(
    client
      .getQueryData<{ pages: CapturePage[] }>(captureKeys.list({ unorganized: true }))
      ?.pages[0]?.items.map(item => item.id),
  ).toEqual(['first', 'last']);
  const all = client.getQueryData<{ pages: CapturePage[] }>(captureKeys.list({}));
  expect(all?.pages[0]?.items.map(item => item.id)).toEqual(['first', target.id, 'last']);
  expect(all?.pages[0]?.nextCursor).toBe('next');
});
