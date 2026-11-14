package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.function.Supplier;

public interface TaskFence {
  <T> T fenced(ExecutionLease lease, Supplier<T> work);
}
