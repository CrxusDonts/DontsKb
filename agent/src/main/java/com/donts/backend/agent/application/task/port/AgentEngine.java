package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.AgentExecutionOutcome;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

public interface AgentEngine {
  AgentExecutionOutcome execute(
      ExecutionLease lease, Consumer<String> delta, BooleanSupplier keepRunning);
}
