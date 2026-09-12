import { expect, it } from 'vitest';
import { modelUsage } from '../../../../../src/modules/agent/infrastructure/pi-agent-usage';
it('counts cached input as input, without double-counting it in the total', () => {
  expect(modelUsage({ input: 90, output: 54, cacheRead: 36352, cacheWrite: 0, totalTokens: 36496 })).toEqual({
    inputTokens: 36442,
    outputTokens: 54,
    totalTokens: 36496,
    cacheReadTokens: 36352,
    cacheWriteTokens: 0,
  });
});
