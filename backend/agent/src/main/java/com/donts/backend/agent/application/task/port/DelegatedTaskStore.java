package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;

/** 父任务租约内的派生登记、幂等重放与完成存储。 */
public interface DelegatedTaskStore {
  DelegatedTaskBatch start(RunLease lease, String callId, List<DelegatedAssignment> assignments);

  DelegatedTaskView finish(RunLease lease, String id, String status, String summary);
}
