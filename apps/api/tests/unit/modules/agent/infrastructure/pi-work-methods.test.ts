import { expect, it } from 'vitest';
import {
  availableWorkMethods,
  createWorkMethodTool,
} from '../../../../../src/modules/agent/infrastructure/pi-work-methods';

it('publishes only the work method matching the current capability and keeps legacy catalogs available', () => {
  expect(availableWorkMethods('knowledge-answer').map(item => item.name)).toEqual(['knowledge-answer']);
  expect(availableWorkMethods('content-edit').map(item => item.name)).toEqual(['content-edit']);
  expect(availableWorkMethods()).toHaveLength(3);
});
it('restricts the model-facing method schema to the current mode', () => {
  const tool = createWorkMethodTool('knowledge-answer');
  const schema = JSON.stringify(tool.parameters);
  expect(schema).toContain('knowledge-answer');
  expect(schema).not.toContain('content-edit');
});
