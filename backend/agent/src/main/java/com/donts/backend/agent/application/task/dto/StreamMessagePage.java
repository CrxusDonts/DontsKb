package com.donts.backend.agent.application.task.dto;

import java.util.List;

/**
 * A page of messages closed at or before a fixed conversation sequence.
 *
 * @param snapshotSequence immutable conversation high water mark
 * @param items ordered closed messages
 * @param nextCursor opaque continuation, absent on the final page
 */
public record StreamMessagePage(
    long snapshotSequence, List<StreamMessageView> items, String nextCursor) {
  public StreamMessagePage {
    items = List.copyOf(items);
  }
}
