package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

public interface AgentEngine {
  ModelView model(String owner);

  String execute(ExecutionLease lease, Consumer<String> delta, BooleanSupplier keepRunning);
}
