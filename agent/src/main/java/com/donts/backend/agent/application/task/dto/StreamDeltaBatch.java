package com.donts.backend.agent.application.task.dto;

import java.util.List;

/**
 * Stable identity and ordered fragments for one run-scoped stream commit.
 *
 * @param batchId retry-stable batch identifier
 * @param ordinal position within the run
 * @param parts ordered fragments
 */
public record StreamDeltaBatch(String batchId, long ordinal, List<DeltaPart> parts) {
  public StreamDeltaBatch {
    parts = List.copyOf(parts);
  }
}
