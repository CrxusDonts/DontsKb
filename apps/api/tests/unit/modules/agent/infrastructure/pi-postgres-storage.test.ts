import { prepareStorageCommit } from '@earendil-works/pi-agent-core';
import { expect, it } from 'vitest';
import { advancePiStats } from '../../../../../src/modules/agent/infrastructure/pi-postgres-storage';

const zeroUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

it('derives durable message and usage statistics from one prepared commit', () => {
  const prepared = prepareStorageCommit(
    [
      {
        kind: 'entry',
        entry: {
          id: 'message-1',
          parentId: null,
          type: 'message',
          message: { role: 'user', content: 'Hi', timestamp: 1 },
        },
      },
      {
        kind: 'usage',
        row: { id: 'usage-1', adjustment: false, usage: { ...zeroUsage, input: 3, output: 2, totalTokens: 5 } },
      },
    ],
    1,
    10,
  );
  expect(advancePiStats({ messageCount: 0, usage: zeroUsage }, prepared.writes)).toMatchObject({
    messageCount: 1,
    usage: { totalTokens: 5 },
  });
});
