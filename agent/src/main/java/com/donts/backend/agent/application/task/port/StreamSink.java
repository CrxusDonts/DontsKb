package com.donts.backend.agent.application.task.port;

import java.util.function.Consumer;

/** Ordered stream sink that also accepts thinking fragments and control boundaries. */
public interface StreamSink extends Consumer<String> {
  /** Accept a thinking fragment. */
  void thinking(String text);

  /** Commit all earlier fragments before a control event. */
  void boundary();
}
