package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.function.BooleanSupplier;

/** 准备明确业务目标的文章候选。 */
interface DocumentWorkflow {
  String type();

  CandidateView prepare(
      ExecutionLease lease, DocumentWorkflowSource source, BooleanSupplier active);
}
