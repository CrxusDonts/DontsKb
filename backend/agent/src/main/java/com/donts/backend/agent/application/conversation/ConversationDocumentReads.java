package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 在授权读取成功后，以当前租约持久化可信文档事实。 */
@Component
@RequiredArgsConstructor
public class ConversationDocumentReads {
  /** 持久化事实的存储。 */
  private final ConversationWorkingSetStore store;

  /** 当前任务的会话与租约围栏。 */
  private final TaskFence tasks;

  public void record(ExecutionLease lease, String document, String title, long revision) {
    tasks.fenced(
        lease,
        () -> {
          store.recordRead(lease, document, title, revision);
          return null;
        });
  }
}
