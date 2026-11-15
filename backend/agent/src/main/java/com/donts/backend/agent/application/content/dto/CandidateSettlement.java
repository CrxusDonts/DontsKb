package com.donts.backend.agent.application.content.dto;

import java.util.Set;

/**
 * 当前目标下候选或作品的权威收口状态。
 * @param status clear、needs_approval、needs_correction 或 incomplete
 * @param reason 可见的状态说明，可为空
 */
public record CandidateSettlement(String status, String reason) {
  public CandidateSettlement {
    if (!Set.of("clear", "needs_approval", "needs_correction", "incomplete").contains(status)) {
      throw new IllegalArgumentException("Invalid candidate settlement");
    }
  }
}
