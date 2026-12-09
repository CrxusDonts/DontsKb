import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../src/app/query-keys';
import { agentWriteEvent, readAgentWrite } from '../../../../src/features/personal-agent/approval/write-recovery';
import type { PersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';
import { TaskResyncRequired, type TaskSnapshot } from '../../../../src/features/personal-agent/runtime/task-stream';
import { useConversationStream } from '../../../../src/features/personal-agent/runtime/use-conversation-stream';

function makeSnapshot(sequence: number, proposals: Array<Record<string, unknown>>): TaskSnapshot {
  return {
    conversation: {
      id: 'conv-1',
      title: 'Test',
      sequence,
      createdAt: '2026-12-09T00:00:00Z',
      updatedAt: '2026-12-09T00:00:00Z',
    },
    sequence,
    messages: [],
    tasks: [
      {
        id: 'task-1',
        status: 'completed',
        proposals,
      },
    ],
  } as unknown as TaskSnapshot;
}

describe('useConversationStream', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('notifies editor and invalidates caches when auto-applied proposals arrive via reconnect snapshot', async () => {
    const origin = 'https://example.test';
    const owner = 'user-1';
    const cache = new QueryClient();
    const invalidateSpy = vi.spyOn(cache, 'invalidateQueries').mockResolvedValue(undefined);
    const writeEvents = vi.fn();
    window.addEventListener(agentWriteEvent, writeEvents);

    const historicalProposal = {
      id: 'prop-old',
      kind: 'document_edit',
      status: 'applied',
      autoApproved: true,
      targetId: 'doc-old',
      receipt: { targetId: 'doc-old', revision: 1 },
    };
    const autoAppliedDoc = {
      id: 'prop-doc-new',
      kind: 'document_edit',
      status: 'applied',
      autoApproved: true,
      targetId: 'doc-1',
      receipt: { targetId: 'doc-1', revision: 2 },
    };
    const autoAppliedCapture = {
      id: 'prop-cap-new',
      kind: 'capture_note',
      status: 'applied',
      autoApproved: true,
      targetId: 'cap-1',
      receipt: { targetId: 'cap-1', revision: 1 },
    };

    const snapshot = vi
      .fn()
      .mockResolvedValueOnce(makeSnapshot(1, [historicalProposal]))
      .mockResolvedValueOnce(makeSnapshot(2, [historicalProposal, autoAppliedDoc, autoAppliedCapture]))
      .mockResolvedValueOnce(makeSnapshot(3, [historicalProposal, autoAppliedDoc, autoAppliedCapture]));

    let observeCall = 0;
    const observe = vi.fn(async function* (_id: string, _after: number, signal: AbortSignal) {
      observeCall++;
      if (observeCall === 1) {
        // Simulate SSE disconnect / 30s watchdog resync while the server auto-applies proposals.
        throw new TaskResyncRequired();
      }
      await new Promise<void>(resolve => {
        if (signal.aborted) {
          resolve();
          return;
        }
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    });

    const api = { snapshot, observe } as unknown as PersonalAgentApi;
    const inFlightTarget = { current: null as string | null };
    const scopedErrorOwner = { current: null as string | null };
    const onResetModelState = vi.fn();
    const setBusy = vi.fn();
    const refreshSchedules = vi.fn();

    const { rerender, unmount } = renderHook(
      ({ reconnect, scopeGeneration }: { reconnect: number; scopeGeneration: number }) =>
        useConversationStream({
          api,
          cache,
          origin,
          owner,
          selectionKey: 'sel-1',
          conversationId: 'conv-1',
          conversationsQueryKey: queryKeys.personalAgent.conversations(origin, owner),
          scopeGeneration,
          reconnect,
          refreshSchedules,
          inFlightTarget,
          scopedErrorOwner,
          onResetModelState,
          setBusy,
        }),
      { initialProps: { reconnect: 0, scopeGeneration: 1 } },
    );

    // Wait for initial snapshot seed; historical applied proposal must NOT publish a write or invalidate caches.
    await waitFor(() => expect(snapshot).toHaveBeenCalledTimes(1));
    expect(readAgentWrite(origin, owner, 'doc-old')).toBeNull();
    expect(invalidateSpy).not.toHaveBeenCalled();

    // After disconnect/watchdog backoff (2s for failures=1), reconnect snapshot catches up.
    await waitFor(() => expect(snapshot).toHaveBeenCalledTimes(2), { timeout: 4000 });

    await waitFor(() => {
      expect(readAgentWrite(origin, owner, 'doc-1')).toEqual({
        operationId: 'prop-doc-new',
        status: 'applied',
      });
    });
    expect(readAgentWrite(origin, owner, 'doc-old')).toBeNull();
    expect(writeEvents).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        predicate: expect.any(Function),
      }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.captures.root });

    // A subsequent manual reconnect with the same proposals must not double-publish.
    invalidateSpy.mockClear();
    rerender({ reconnect: 1, scopeGeneration: 1 });
    await waitFor(() => expect(snapshot).toHaveBeenCalledTimes(3));
    expect(writeEvents).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(onResetModelState).not.toHaveBeenCalled();

    // Changing scopeGeneration resets model state and busy via ref tracking.
    act(() => {
      rerender({ reconnect: 1, scopeGeneration: 2 });
    });
    expect(onResetModelState).toHaveBeenCalledTimes(1);
    expect(setBusy).toHaveBeenCalledWith(false);

    unmount();
    window.removeEventListener(agentWriteEvent, writeEvents);
  });
});
