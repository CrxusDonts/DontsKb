package com.donts.backend.agent.application.capability.port;

import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import java.util.Optional;

/** 任务级不可变能力快照。 */
public interface CapabilityStore {
  void insert(String ownerId, CapabilitySnapshot snapshot);

  Optional<CapabilitySnapshot> find(String ownerId, String taskId);
}
