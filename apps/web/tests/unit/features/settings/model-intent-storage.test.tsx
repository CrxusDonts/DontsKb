import { beforeEach, expect, it } from 'vitest';
import {
  clearModelIntent,
  listModelIntents,
  writeModelIntent,
} from '../../../../src/features/settings/model-intent-storage';

beforeEach(() => localStorage.clear());
it('reads only current operation slots and leaves obsolete single-slot data untouched', () => {
  const key = 'model-intents';
  const operationId = '00000000-0000-4000-8000-000000000001';
  const value = { body: { operationId } };
  localStorage.setItem(key, JSON.stringify(value));
  expect(listModelIntents(key)).toEqual([]);
  expect(localStorage.getItem(key)).toBe(JSON.stringify(value));
  writeModelIntent(key, operationId, value);
  expect(listModelIntents(key)).toEqual([value]);
  clearModelIntent(key, operationId);
  expect(listModelIntents(key)).toEqual([]);
  expect(localStorage.getItem(key)).toBe(JSON.stringify(value));
});
