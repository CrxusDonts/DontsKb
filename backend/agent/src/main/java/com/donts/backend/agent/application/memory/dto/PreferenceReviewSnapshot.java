package com.donts.backend.agent.application.memory.dto;

import java.util.List;

/**
 * 同一账号在推理前可用于比较的偏好与候选。
 *
 * @param active 生效偏好及其修订
 * @param pending 来自独立用户任务的临时观察
 */
public record PreferenceReviewSnapshot(
    List<PreferenceCandidate> active, List<PendingPreferenceCandidate> pending) {
  public PreferenceReviewSnapshot {
    active = List.copyOf(active);
    pending = List.copyOf(pending);
  }
}
