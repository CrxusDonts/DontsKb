import { describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { ContentOperationError, ContentValidationError } from '@dontskb/editor';
import {
  AgentToolFailure,
  boundedToolResult,
  createRepeatedFailureGuard,
  describeToolFailure,
  failureFacts,
} from '../../../../../src/modules/agent/application/agent-tool-failure';
describe('safe tool recovery protocol', () => {
  it('reports size exhaustion as actionable instead of an unknown failure', () => {
    let failure: unknown;
    try {
      boundedToolResult({ body: 'x'.repeat(100001) });
    } catch (error) {
      failure = error;
    }
    expect(describeToolFailure(failure)).toMatchObject({ code: 'result_too_large', retryable: true });
  });
  it('does not expose unknown exception text or make it blindly retryable', () => {
    const result = describeToolFailure(new Error('Authorization: secret provider response'));
    expect(result.retryable).toBe(false);
    expect(JSON.stringify(result)).not.toContain('secret');
  });
  it('distinguishes invalid arguments, revision conflicts and access denial', () => {
    for (const [name, code] of [
      ['ZodError', 'invalid_arguments'],
      ['RevisionConflictError', 'revision_conflict'],
      ['UnauthorizedException', 'access_denied'],
    ]) {
      const error = new Error('private');
      error.name = name!;
      expect(describeToolFailure(error).code).toBe(code);
    }
  });
  it('does not turn a lost run lease into a retryable revision conflict', () => {
    const result = describeToolFailure(new ConflictException('Run lease is no longer valid'));
    expect(result.code).toBe('tool_failed');
    expect(result.retryable).toBe(false);
  });
  it('keeps caller-supplied locating detail such as conflicting revisions', () => {
    const result = describeToolFailure(new AgentToolFailure('revision_conflict', { expected: 17, provided: 16 }));
    expect(result).toMatchObject({
      code: 'revision_conflict',
      retryable: true,
      detail: { expected: 17, provided: 16 },
    });
  });
  it('projects content validation issues instead of discarding them', () => {
    const issues = Array.from({ length: 49 }, (_, index) => ({
      code: 'missing_block_id' as const,
      path: ['content', index, 'attrs', 'blockId'] as (string | number)[],
      message: 'addressable block requires a non-empty blockId',
    }));
    const result = describeToolFailure(new ContentOperationError('invalid_content', 2, 'intro', issues));
    expect(result).toMatchObject({
      code: 'content_invalid',
      retryable: true,
      detail: { operationCode: 'invalid_content', operationIndex: 2, blockId: 'intro', issueCount: 49 },
    });
    expect(result.detail!.issues).toHaveLength(10);
    expect((result.detail!.issues as unknown[])[0]).toEqual({
      code: 'missing_block_id',
      path: ['content', 0, 'attrs', 'blockId'],
      message: 'addressable block requires a non-empty blockId',
    });
    expect(result.nextAction).not.toBe(describeToolFailure(new Error('x')).nextAction);
  });
  it('reports a missing block anchor as not_found naming the block', () => {
    expect(describeToolFailure(new ContentOperationError('block_not_found', 1, 'gone'))).toMatchObject({
      code: 'not_found',
      retryable: true,
      detail: { blockId: 'gone', operationIndex: 1 },
    });
  });
  it('maps structured validation errors and never invents detail for unknown ones', () => {
    const result = describeToolFailure(
      new ContentValidationError([
        { code: 'invalid_structure', path: ['content', 0], blockId: 'tbl', message: 'Invalid content for node table' },
      ]),
    );
    expect(result).toMatchObject({
      code: 'content_invalid',
      detail: {
        issueCount: 1,
        issues: [
          {
            code: 'invalid_structure',
            path: ['content', 0],
            blockId: 'tbl',
            message: 'Invalid content for node table',
          },
        ],
      },
    });
    expect(describeToolFailure(new Error('private provider text'))).not.toHaveProperty('detail');
  });
  it('marks an ambiguous edit target retryable and keeps proposal state authoritative', () => {
    expect(
      describeToolFailure(new AgentToolFailure('ambiguous_target', { blockId: 'p', matchCount: 3 })),
    ).toMatchObject({ code: 'ambiguous_target', retryable: true });
    expect(
      describeToolFailure(new AgentToolFailure('proposal_state_conflict', { proposalState: { status: 'applied' } })),
    ).toMatchObject({ code: 'proposal_state_conflict', retryable: false });
  });
  it('stops a repeated identical failure instead of letting the model loop on it', () => {
    const guard = createRepeatedFailureGuard();
    const invalid = () =>
      describeToolFailure(
        new AgentToolFailure('invalid_arguments', { issues: [{ path: ['edits'], message: 'Required' }] }),
      );
    expect(guard.record('prepare_change', { documentId: 'a', edits: [] }, invalid())).toMatchObject({
      retryable: true,
      code: 'invalid_arguments',
    });
    const repeated = guard.record('prepare_change', { edits: [], documentId: 'a' }, invalid());
    expect(repeated.retryable).toBe(false);
    expect(repeated.nextAction).toMatch(/stop/i);
    expect(repeated.detail).toMatchObject({ repeatedFailures: 2, issues: [{ path: ['edits'], message: 'Required' }] });
    expect(guard.record('prepare_change', { documentId: 'b', edits: [] }, invalid()).retryable).toBe(true);
    expect(
      guard.record(
        'prepare_change',
        { documentId: 'a', edits: [] },
        describeToolFailure(new AgentToolFailure('revision_conflict', { expected: 17, provided: 16 })),
      ).retryable,
    ).toBe(true);
    expect(guard.record('prepare_page_operation', { documentId: 'a', edits: [] }, invalid()).retryable).toBe(true);
  });
  it('projects failure evidence small enough to keep as trace attributes', () => {
    const invalid = describeToolFailure(
      new ContentValidationError([
        { code: 'missing_block_id', path: ['content', 0], message: 'needs an id' },
        { code: 'missing_block_id', path: ['content', 1], message: 'needs an id' },
        { code: 'invalid_structure', path: ['content', 2], blockId: 'tbl', message: 'invalid table' },
      ]),
    );
    expect(failureFacts(invalid)).toEqual({ issueCount: 3, issueCodes: ['missing_block_id', 'invalid_structure'] });
    expect(
      failureFacts(describeToolFailure(new AgentToolFailure('revision_conflict', { expected: 17, provided: 16 }))),
    ).toEqual({ expected: 17, provided: 16 });
    expect(failureFacts(describeToolFailure(new Error('private provider text')))).toEqual({});
  });
});
