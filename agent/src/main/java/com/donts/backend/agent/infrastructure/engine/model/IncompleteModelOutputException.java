package com.donts.backend.agent.infrastructure.engine.model;

public final class IncompleteModelOutputException extends RuntimeException {
  public IncompleteModelOutputException() {
    super("Model output did not finish normally");
  }
}
