package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.WorkingSetEntry;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;
import java.util.Optional;

/** 读取当前本人会话的可信任务事实。 */
public interface ConversationWorkingSetStore {
  List<TaskView> tasks(String owner, String conversation);

  List<WorkingSetEntry> productFacts(String owner, String conversation);

  List<WorkingSetEntry> materialFacts(String owner, String conversation);

  List<WorkingSetEntry> documentReads(String owner, String conversation);

  void recordRead(ExecutionLease lease, String documentId, String title, long revision);

  Optional<FrozenConversationContext> frozen(String owner, String task, long goalRevision);

  void freeze(String owner, String task, long goalRevision, FrozenConversationContext context);
}
