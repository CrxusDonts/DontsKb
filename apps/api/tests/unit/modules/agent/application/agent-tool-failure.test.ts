import { describe, expect, it } from 'vitest';
import { boundedToolResult, describeToolFailure } from '../../../../../src/modules/agent/application/agent-tool-failure';
describe('safe tool recovery protocol', () => {
 it('reports size exhaustion as actionable instead of an unknown failure', () => {
  let failure: unknown; try { boundedToolResult({ body: 'x'.repeat(100001) }); } catch (error) { failure = error; }
  expect(describeToolFailure(failure)).toMatchObject({ code: 'result_too_large', retryable: true });
 });
 it('does not expose unknown exception text or make it blindly retryable', () => {
  const result = describeToolFailure(new Error('Authorization: secret provider response'));
  expect(result.retryable).toBe(false); expect(JSON.stringify(result)).not.toContain('secret');
 });
 it('distinguishes invalid arguments, revision conflicts and access denial', () => {
  for (const [name, code] of [['ZodError', 'invalid_arguments'], ['RevisionConflictError', 'revision_conflict'], ['UnauthorizedException', 'access_denied']]) {
   const error = new Error('private'); error.name = name!; expect(describeToolFailure(error).code).toBe(code);
  }
 });
});
