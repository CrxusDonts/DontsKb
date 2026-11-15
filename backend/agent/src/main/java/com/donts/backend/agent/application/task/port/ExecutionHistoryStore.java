package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;

public interface ExecutionHistoryStore {
  void toolExecution(ExecutionLease lease, ExecutionItemDetail detail);

  ExecutionItemPage executionItems(String owner, String task, String cursor);

  ExecutionItemDetail executionItem(String owner, String task, String item);

  void sandboxEvent(ExecutionLease lease, SandboxEventView event);
}
